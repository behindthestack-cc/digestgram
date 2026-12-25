// The steps of a refresh. Each is one of the ordinary jobs with its own run; none is written a second
// time. `begin` starts a step's job; `complete` reads what a run that ended well has made.

import { getConfig } from '../config.js';
import * as db from '../db.js';
import { collectionSnapshot } from '../db.js';
import { analysisView, createQuestionRun } from '../db/questions.js';
import { inTransaction } from '../db/parts.js';
import { setRefreshOf } from '../db/refreshLine.js';
import { takeOver } from '../db/takenOver.js';
import { readerVerdicts } from '../db/analyses.js';
import { commentSetRecord } from '../db/comments.js';
import { walkBubble, type WalkDeps } from '../pipeline/walk.js';
import { snapshotsOf } from '../pipeline/runPlan.js';
import { createRun } from '../pipeline/runLedger.js';
import { runJob } from '../pipeline/runJob.js';
import { judgeAgain } from '../pipeline/jev.js';
import { mtprotoTelegram } from '../pipeline/mtprotoTelegram.js';
import { makeCriteriaSelection } from '../pipeline/criteriaSelection.js';
import { shapeDigest, windowEndOf, writeDigestFrom } from '../pipeline/digest.js';
import { standInVerdict } from '../pipeline/digestCorpus.js';
import { digestCost, digestPrices } from '../pipeline/digestEstimate.js';
import { mostOutputOf, writerRoom } from '../pipeline/digestLimits.js';
import { startSelection } from '../selections/job.js';
import { readSource } from '../selections/source.js';
import { templateSource } from '../combine/template.js';
import { startMerge } from '../combine/job.js';
import { collectionRow } from '../combine/read.js';
import { askable, read, write } from '../questions/job.js';
import { startReadJob } from '../questions/missing.js';
import { startAnswerJob } from '../questions/job.js';
import { postsAsked } from '../questions/posts.js';
import { commentsAsked } from '../questions/commentsAsked.js';
import { estimateOf, keptAnswerSizes, pricesOf } from '../questions/estimate.js';
import { questionParts } from '../questions/task.js';
import { wholeParts } from '../questions/reading.js';
import { PART_POSTS } from '../readers/limits.js';
import { READER_WORDING } from '../questions/prompt.js';
import { RECONCILER_WORDING } from '../reconciler/prompt.js';
import { askedComments } from '../readers/split.js';
import { checkForRun } from '../scopeCheck/attach.js';
import { checkFor, estimateScopeCheck } from '../scopeCheck/job.js';
import { switchedOff } from '../scopeCheck/switches.js';
import { scopePrices } from '../scopeCheck/prices.js';
import { warm } from '../scopeCheck/facts.js';
import { startCommentFetch } from '../comments/job.js';
import { startJudging } from '../comments/judge.js';
import { appVersion } from '../version.js';
import { recorded, type DigestSnapshot } from '../snapshot.js';
import { sleep } from '../util.js';
import { valueOf } from '../../shared/snapshotValue.js';
import { NOTHING } from '../../shared/thenRun.js';
import type { Id, PostRecord, Project, RunSummary } from '../../shared/types.js';
import type { DigestLength } from '../../shared/digestLength.js';
import { reusingClassify } from './reuse.js';
import { readSameChannels } from './sameChannels.js';
import { takeoverFrom } from './takeover.js';
import type { StoredStep } from './types.js';

export interface Chain {
  refreshId: Id;
  projectId: Id;
  steps: StoredStep[];
}

export type Begun =
  | { run: Id }
  /** It is there already. */
  | { done: true }
  | { ask: { nowUsd: number | null; nowHighUsd: number | null } }
  | { error: string };

/** The name of the collection of an old selection, or else the day it was read. */
function collectionLabel(selectionId: Id): string {
  const id = db.selectionRecord(selectionId)?.collectionId;
  const row = id ? collectionRow(id) : null;
  return row?.name ?? (row ? `the collection of ${row.createdAt.slice(0, 10)}` : 'an earlier collection');
}

const project = (id: Id): Project => {
  const found = db.getProject(id);
  if (!found) throw new Error('Project not found.');
  return found;
};

/** The new selection that stands for an old one, as far as the steps have made it. */
const counterpart = (chain: Chain, oldId: Id): Id | null => {
  for (const step of chain.steps) if (step.made[oldId]) return step.made[oldId]!;
  return null;
};

/** The collection the chain ends with, or has made so far. */
export function collectionMade(steps: StoredStep[]): Id | null {
  return steps.filter((s) => s.result?.kind === 'collection').at(-1)?.result?.id ?? null;
}

export async function beginStep(chain: Chain, step: StoredStep): Promise<Begun> {
  const spec = step.spec;
  switch (spec.kind) {
    case 'walk':
      return beginWalk(chain, step);
    case 'merge': {
      const sources = spec.sources.map(({ step: number, shortName }) => ({ row: collectionRow(chain.steps[number - 1]!.result!.id)!, shortName }));
      return { run: startMerge(chain.projectId, sources) };
    }
    case 'selection':
      return beginSelection(chain, step);
    case 'comments':
      return beginComments(chain, step);
    case 'question':
      return beginQuestion(chain, step);
    case 'digest':
      return beginDigest(chain, step);
  }
}

/** Reads from the run of a step that ended well what it made; says why where that isn’t whole. */
export function completeStep(step: StoredStep, run: RunSummary): string | null {
  const spec = step.spec;
  if (spec.kind === 'walk') completeWalk(step, run.collectionId!, run.selectionId);
  else if (spec.kind === 'merge') {
    step.result = { kind: 'collection', id: run.collectionId! };
    setRefreshOf('collection', run.collectionId!, spec.of);
  } else if (spec.kind === 'selection') step.result = { kind: 'selection', id: run.selectionId! };
  else if (spec.kind === 'comments') step.result = { kind: 'commentSet', id: run.commentSetId! };
  else if (spec.kind === 'question') step.result = { kind: 'analysis', id: run.analysisId! };
  else {
    step.result = { kind: 'digest', id: run.digestId! };
    if (run.analysisId) setRefreshOf('analysis', run.analysisId, spec.of);
  }
  // A run whose readers failed in some parts ends well, and its question is still open.
  if (spec.kind === 'question' && analysisView(run.analysisId!)?.status !== 'finished') {
    return 'Part of the selection wasn’t read. Going on reads what is missing.';
  }
  return null;
}

/** Takes a walk's collection into the chain, also one that broke off. */
export function completeWalk(step: StoredStep, collectionId: Id, selectionId: Id | null): void {
  const spec = step.spec;
  if (spec.kind !== 'walk') return;
  step.result = { kind: 'collection', id: collectionId };
  const ids = db.selectionIdsOfCollection(collectionId);
  // The walk's own selection is made first; the one with the criteria only when the walk ended.
  const walk = ids[0];
  const criteria = spec.criteriaSelectionId && selectionId !== walk ? selectionId : null;
  for (const [oldId, newId] of [
    [spec.walkSelectionId, walk],
    [spec.criteriaSelectionId, criteria],
  ]) {
    if (oldId && newId) step.made[oldId] = newId;
  }
}

function beginWalk(chain: Chain, step: StoredStep): Begun {
  const spec = step.spec as Extract<StoredStep['spec'], { kind: 'walk' }>;
  const { plan } = spec;
  const own = plan.walkQuestion.own;
  const cfg = getConfig();
  const runId = createRun(
    chain.projectId,
    { planner: cfg.llm.plannerModel, filter: cfg.llm.filterModel, writer: cfg.llm.writerModel, jev: plan.jev.model },
    plan.lookbackHours,
    snapshotsOf(plan),
    own,
    // Nothing follows the walk by itself: the chain starts the next step.
    { choice: NOTHING },
  );
  const collectionId = db.collectionOfRun(runId);
  const selectionId = db.selectionOfRun(runId);
  step.result = { kind: 'collection', id: collectionId };
  setRefreshOf('collection', collectionId, spec.of);
  setRefreshOf('selection', selectionId, spec.of);
  runJob(runId, async (ledger) => {
    const selectionVerdict = plan.jev.enabled && !own ? (v: Parameters<typeof judgeAgain>[0]) => judgeAgain(v, plan.selection) : undefined;
    const classify = reusingClassify({ collectionId, selectionId, brief: plan.walkQuestion.brief, jev: plan.jev, selectionVerdict: selectionVerdict ?? ((v) => v) });
    const deps: WalkDeps = { telegram: mtprotoTelegram, classify, selectionVerdict, pause: sleep, ledger, runId };
    const walked = spec.channels
      ? await readSameChannels(spec.channels.list, spec.channels.edges, plan.walk, { ...deps, selectionVerdict: selectionVerdict ?? ((v) => v) })
      : await walkBubble(plan.seeds, plan.walk, deps);
    if (walked.outcome === 'cancelled') return ledger.cancelled();
    db.finishWalk(runId);
    if (own) {
      const made = await makeCriteriaSelection(runId, selectionId, plan, ledger);
      if (made === null) return;
      setRefreshOf('selection', made, spec.of);
    }
    ledger.done(null);
  });
  return { run: runId };
}

function beginSelection(chain: Chain, step: StoredStep): Begun {
  const spec = step.spec as Extract<StoredStep['spec'], { kind: 'selection' }>;
  const oldId = spec.of.id;
  const there = counterpart(chain, oldId);
  if (there && db.selectionRecord(there)?.status === 'finished') {
    step.result = { kind: 'selection', id: there };
    return { done: true };
  }
  const collectionId = collectionMade(chain.steps)!;
  const made = spec.fromOldId ? counterpart(chain, spec.fromOldId) : null;
  // Of a merged collection, the walks' own selections belong to the parts and not to it.
  const parent = made && db.selectionRecord(made)?.collectionId === collectionId ? made : null;
  const walk = db.walkOfCollection(collectionId)?.selectionId ?? null;
  const fromId = parent ?? walk;
  const template = fromId ? null : templateSource(collectionId, undefined);
  if (template && !template.ok) return { error: template.error };
  const source = fromId ? readSource(fromId) : template!.source;
  if (!source) return { error: 'The selection to make it from is gone.' };
  const started = startSelection(source, spec.settings, { name: spec.name ?? undefined });
  if (!started.ok) return { error: started.error };
  setRefreshOf('selection', started.selectionId, spec.of);
  step.made[oldId] = started.selectionId;
  return { run: started.runId };
}

/** The set the comments step of a selection made. */
const commentSetFor = (chain: Chain, oldSelectionId: Id): Id | null =>
  chain.steps.find((s) => s.spec.kind === 'comments' && s.spec.oldSelectionId === oldSelectionId)?.result?.id ?? null;

async function beginComments(chain: Chain, step: StoredStep): Promise<Begun> {
  const spec = step.spec as Extract<StoredStep['spec'], { kind: 'comments' }>;
  const selectionId = counterpart(chain, spec.oldSelectionId);
  if (!selectionId) return { error: 'The selection of these comments wasn’t made.' };
  // Its comments were fetched, and only Jev's answers are missing: they aren't fetched again.
  const before = step.runId ? db.getRun(step.runId)?.commentSetId : null;
  if (before && commentSetRecord(before)?.status === 'finished') {
    step.result = { kind: 'commentSet', id: before };
    const judging = startJudging(before);
    return judging.ok ? { run: judging.runId } : { done: true };
  }
  const choice = { ...spec.choice };
  if (choice.posts === 'marked') {
    const wanted = new Set(spec.markedMessages);
    choice.marked = db.listPosts(selectionId, { stage: 'jev' }).filter((p) => wanted.has(`${p.channelTgId}:${p.msgId}`)).map((p) => p.id!);
  }
  const started = await startCommentFetch(selectionId, choice);
  return started.ok ? { run: started.runId } : { error: started.error };
}

/** The gate before a step that costs money: what it costs now against what was shown. */
function gate(step: StoredStep, now: { nowUsd: number | null; nowHighUsd: number | null }): Begun | null {
  const high = now.nowHighUsd;
  const within = (limit: number | null) => high !== null && limit !== null && high <= limit;
  if (within(step.shownHighUsd)) return null;
  // “Go on” was said to this price.
  if (step.approved && (step.approved.highUsd === null ? high === null : within(step.approved.highUsd))) return null;
  return { ask: now };
}

async function beginQuestion(chain: Chain, step: StoredStep): Promise<Begun> {
  const spec = step.spec as Extract<StoredStep['spec'], { kind: 'question' }>;
  // A question that was read in part goes on by reading what is missing.
  const before = step.runId ? db.getRun(step.runId)?.analysisId : null;
  const view = before ? analysisView(before) : null;
  if (view) {
    step.result = { kind: 'analysis', id: before! };
    if (view.status === 'finished') return { done: true };
    const reading = startReadJob(before!);
    if (reading.ok) return { run: reading.runId };
    const answering = startAnswerJob(before!);
    return answering.ok ? { run: answering.runId } : { error: answering.error };
  }

  const selectionId = counterpart(chain, spec.oldSelectionId);
  if (!selectionId) return { error: 'The selection of this question wasn’t made.' };
  const old = spec.snapshot;
  const setId = old.comments ? commentSetFor(chain, spec.oldSelectionId) : null;
  if (old.comments && !setId) return { error: 'This question read comments, and they weren’t fetched.' };
  const onlyPosts = old.comments?.only !== undefined;
  const from = askable(selectionId, undefined, setId ? { set: setId, onlyPosts } : undefined);
  if (!from.ok) return { error: from.error };

  const comments = setId ? commentsAsked(setId, selectionId, undefined, onlyPosts) : undefined;
  const { comments: _old, only: _only, ...rest } = old;
  const snapshot = {
    ...rest,
    version: comments ? (4 as const) : (3 as const),
    wording: recorded(READER_WORDING),
    reconciler: { ...old.reconciler, wording: recorded(RECONCILER_WORDING) },
    limits: {
      partChars: recorded(Math.min(valueOf(old.limits.partChars)!, getConfig().analysis.partChars)),
      partPosts: recorded(Math.min(valueOf(old.limits.partPosts)!, PART_POSTS)),
    },
    ...(comments ? { comments } : {}),
  };
  const taken = takeoverFrom(spec.of.id, snapshot, from.posts, collectionLabel(spec.oldSelectionId));
  const takenIds = new Set(taken.posts.map((p) => p.postId));
  const posts = from.posts.filter((p) => !takenIds.has(p.postId));
  step.notes = taken.differs.length ? [`Every post is read: what differs is ${taken.differs.join(', ')}.`] : [];

  const reader = valueOf(snapshot.models.reader)!;
  const parts = questionParts(snapshot, posts);
  const prices = await pricesOf({ reader, reconciler: valueOf(snapshot.models.reconciler) });
  const price = estimateOf(snapshot, from.posts, prices, { parts, answer: keptAnswerSizes(selectionId, snapshot) });
  // With nothing new to read, the answer is still written from the findings.
  const whole = parts.length === 0 ? estimateOf(snapshot, from.posts, prices, {}) : price;
  const answerOnly = parts.length === 0 && whole.costHighUsd !== null;
  let nowUsd = parts.length === 0 ? (answerOnly ? 0 : null) : price.costUsd;
  let nowHighUsd = parts.length === 0 ? (answerOnly ? whole.costHighUsd : null) : price.costHighUsd;
  const owner = project(chain.projectId);
  const columns = valueOf(snapshot.columns)!;
  const question = valueOf(snapshot.question)!;
  if (!comments && !switchedOff(owner) && !checkFor(selectionId, { question, columns })) {
    await warm(selectionId);
    const check = estimateScopeCheck(selectionId, { question, columns }, ...(await scopePrices(selectionId)));
    const cost = check.ok ? check.estimate.costUsd : 0;
    nowUsd = nowUsd === null || cost === null ? null : nowUsd + cost;
    nowHighUsd = nowHighUsd === null || cost === null ? null : nowHighUsd + cost;
  }
  const asking = gate(step, { nowUsd, nowHighUsd });
  if (asking) return asking;

  const stats = db.emptyStats();
  stats.appVersion = appVersion();
  stats.models = { planner: '', filter: '', writer: '', jev: '', reader, reconciler: valueOf(snapshot.models.reconciler) };
  stats.funnel.postsAfterJev = from.posts.length;
  if (valueOf(snapshot.prompt) && !valueOf(snapshot.prompt)!.changed) stats.promptId = valueOf(snapshot.prompt)!.id;
  stats.estimate = { posts: posts.length, requests: parts.length, reused: takenIds.size, costUsd: nowUsd, costHighUsd: nowHighUsd };
  stats.reading = { posts: posts.length, postsRead: 0, parts: parts.length, partsFailed: 0, findings: 0 };
  const { runId, analysisId } = inTransaction(() => {
    const made = createQuestionRun({
      projectId: chain.projectId,
      collectionId: from.selection.collectionId,
      selectionId,
      stats,
      snapshot,
      parts: parts.map((p) => p.length),
      ...(comments ? { entries: parts.map((p) => p.map((e) => ({ postId: e.postId, comments: askedComments(e) }))) } : {}),
    });
    takeOver(made.analysisId, spec.of.id, taken.posts, taken.everything);
    setRefreshOf('analysis', made.analysisId, spec.of);
    return made;
  });
  if (!comments) checkForRun(runId, selectionId, { question, columns, cited: false, off: false, aboutComments: false });
  step.result = { kind: 'analysis', id: analysisId };
  runJob(runId, (ledger) => (parts.length === 0 ? write(ledger, analysisId) : read(ledger, analysisId, snapshot, wholeParts(parts))));
  return { run: runId };
}

/** What a digest of this selection is written with, by what the old one recorded, and what it costs. */
export async function digestFor(selectionId: Id, old: DigestSnapshot | null, projectId: Id, length: DigestLength) {
  const selection = db.selectionRecord(selectionId)!;
  const { cfg, owner } = recordedSetup(old, project(projectId));
  const snapshot = db.selectionSnapshot(selectionId);
  const modelMaxOutput = await mostOutputOf(cfg.llm.writerModel);
  const shape = shapeDigest({
    project: owner,
    cfg,
    criteria: {
      topicStatement: valueOf(snapshot?.criteria.topicStatement),
      coverage: valueOf(snapshot?.criteria.coverage),
      filterRules: valueOf(snapshot?.criteria.filterRules),
    },
    since: collectionSnapshot(selection.collectionId)?.window.sinceUnix ?? { origin: 'unknown' },
    windowEnd: windowEndOf(selection.collectionId),
    jev: snapshot?.jev.model ?? { origin: 'unknown' },
    length,
    modelMaxOutput,
  });
  const prices = await digestPrices(cfg);
  const range = (posts: PostRecord[]) =>
    digestCost(cfg, prices, { snapshot: shape.snapshot, length, instructions: shape.writerInstructions, room: writerRoom(cfg, length, modelMaxOutput), posts });
  return { cfg, shape, selection, range };
}

async function beginDigest(chain: Chain, step: StoredStep): Promise<Begun> {
  const spec = step.spec as Extract<StoredStep['spec'], { kind: 'digest' }>;
  const selectionId = counterpart(chain, spec.oldSelectionId);
  if (!selectionId) return { error: 'The selection of this digest wasn’t made.' };
  if (!db.selectionRecord(selectionId)) return { error: 'The selection of this digest is gone.' };
  const { cfg, shape, selection, range } = await digestFor(selectionId, spec.snapshot, chain.projectId, spec.length);
  // What readers said in an attempt that broke off isn't paid for again.
  const earlier = step.runId ? db.getRun(step.runId)?.analysisId : null;
  const survivors = db.listPosts(selectionId, { stage: 'jev' });
  const texts = new Map(survivors.map((p) => [p.id!, p.text]));
  const known = new Map(
    [...(earlier ? readerVerdicts(earlier) : [])].filter(([id, v]) => texts.has(id) && JSON.stringify(v) !== JSON.stringify(standInVerdict(texts.get(id)!))),
  );

  const cost = range(survivors);
  const asking = gate(step, { nowUsd: cost.costUsd, nowHighUsd: cost.costHighUsd });
  if (asking) return asking;

  const stats = db.emptyStats();
  stats.appVersion = appVersion();
  stats.models = { planner: '', filter: cfg.llm.filterModel, writer: cfg.llm.writerModel, jev: shape.jevModel ?? '' };
  stats.funnel.postsFetched = db.listPosts(selectionId).length;
  stats.funnel.postsAfterJev = survivors.length;
  stats.funnel.channelsFetched = db.listChannels(selection.collectionId).filter((c) => ['fetched', 'gated_out', 'expanded'].includes(c.status)).length;
  const { collectionId } = selection;
  const runId = db.createDigestRun({ projectId: chain.projectId, collectionId, selectionId, stats });
  runJob(runId, async (ledger) => {
    const digestId = await writeDigestFrom({ runId, collectionId, selectionId, shape, ledger, cancelled: () => ledger.cancelRequested(), known });
    if (digestId === null) ledger.cancelled();
    else ledger.done(digestId);
  });
  return { run: runId };
}

/** The config and project as the old digest recorded them; what it didn't record stays as it is now. */
function recordedSetup(old: DigestSnapshot | null, now: Project) {
  const cfg = structuredClone(getConfig());
  if (!old) return { cfg, owner: now };
  cfg.llm.writerModel = valueOf(old.models.writer) ?? cfg.llm.writerModel;
  cfg.llm.readerModel = valueOf(old.models.reader) ?? cfg.llm.readerModel;
  cfg.llm.proofread = valueOf(old.proofreading) ?? cfg.llm.proofread;
  cfg.llm.proofreadModel = valueOf(old.models.proofread) ?? cfg.llm.proofreadModel;
  cfg.llm.temperature = valueOf(old.limits.temperature) ?? cfg.llm.temperature;
  cfg.analysis.partChars = Math.min(valueOf(old.limits.partChars) ?? cfg.analysis.partChars, cfg.analysis.partChars);
  const settings = { ...now.settings };
  settings.language = valueOf(old.language) ?? settings.language;
  const effort = valueOf(old.reasoningEffort);
  if (effort) settings.reasoningEffort = effort;
  const own = valueOf(old.ownInstructions);
  if (own !== undefined) settings.digestInstructions = own ? (valueOf(old.writerInstructions) ?? '') : '';
  const owner: Project = {
    ...now,
    name: valueOf(old.projectName) ?? now.name,
    settings,
    brief: { ...now.brief, sections: valueOf(old.sections) ?? now.brief.sections, sourceNote: valueOf(old.sourceNote) ?? now.brief.sourceNote },
  };
  return { cfg, owner };
}

