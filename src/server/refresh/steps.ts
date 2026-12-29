// The steps of a refresh. Each is one of the ordinary jobs with its own run; none is written a second
// time. `beginStep` starts a step's job; `completeStep` reads what a run that ended well has made.

import { getConfig } from '../config.js';
import { modelOf } from '../models/roles.js';
import * as db from '../db.js';
import { commentSetRecord } from '../db/comments.js';
import { oldRun } from '../db/refresh.js';
import { setRefreshOf } from '../db/refreshLine.js';
import { storedAnalysis } from '../db/questions.js';
import { startMerge } from '../combine/job.js';
import { collectionRow } from '../combine/read.js';
import { templateSource } from '../combine/template.js';
import { costOfFetch } from '../comments/cost.js';
import { startCommentFetch } from '../comments/job.js';
import { startJudging } from '../comments/judge.js';
import { makeCriteriaSelection } from '../pipeline/criteriaSelection.js';
import { judgeAgain } from '../filter/jev.js';
import { mtprotoTelegram } from '../pipeline/mtprotoTelegram.js';
import { runWalk } from '../pipeline/runWalk.js';
import { createRun } from '../pipeline/walkLedger.js';
import { snapshotsOf } from '../pipeline/runPlan.js';
import { walkBubble, type TelegramPort, type WalkDeps } from '../pipeline/walk.js';
import { estimateAsk, jevPrice } from '../selections/estimate.js';
import { startSelection } from '../selections/job.js';
import { planSelection } from '../selections/plan.js';
import { selectionReady } from '../selections/ready.js';
import { readSource } from '../selections/source.js';
import { status } from '../telegram.js';
import { sleep } from '../util.js';
import { NOTHING } from '../../shared/thenRun.js';
import type { Id, JevVerdict, RunSummary, Seed } from '../../shared/types.js';
import { countWords } from '../../shared/words.js';
import { beginDigest } from './digestAgain.js';
import { beginQuestion } from './questionAgain.js';
import { reusingClassify } from './reuse.js';
import { OTHER_CHANNEL, readSameChannels } from './sameChannels.js';
import { counterpart, gate, nothingKept, type Begun, type Chain } from './step.js';
import type { SpecOf, StoredStep } from './types.js';
import { heldAtStop } from '../stop.js';

/** The collection the chain ends with, or has made so far. */
const collectionMade = (steps: StoredStep[]): Id | null => steps.filter((s) => s.result?.kind === 'collection').at(-1)?.result?.id ?? null;

const goneOf = (label: string) => `The collection that the step “${label}” made was deleted, so this refresh can’t go on. Start a new one from the old collection.`;

export async function beginStep(chain: Chain, step: StoredStep): Promise<Begun> {
  const { spec } = step;
  switch (spec.kind) {
    case 'walk':
      return beginWalk(chain, step, spec);
    case 'merge':
      return beginMerge(chain, spec);
    case 'selection':
      return beginSelection(chain, step, spec);
    case 'comments':
      return beginComments(chain, step, spec);
    case 'question':
      return beginQuestion(chain, step, spec);
    case 'digest':
      return beginDigest(chain, step, spec);
  }
}

const RESULT = { merge: 'collection', selection: 'selection', comments: 'commentSet', question: 'analysis', digest: 'digest' } as const;

/** Reads from the run of a step that ended well what it made; says why where that isn’t whole. */
export function completeStep(step: StoredStep, run: RunSummary): string | null {
  const { spec } = step;
  const { collectionId, selectionId, commentSetId, analysisId, digestId } = run;
  const id = { walk: collectionId, merge: collectionId, selection: selectionId, comments: commentSetId, question: analysisId, digest: digestId }[spec.kind];
  if (!id) return 'What this step made was deleted meanwhile.';
  if (spec.kind === 'walk') completeWalk(step, spec, id);
  else step.result = { kind: RESULT[spec.kind], id };
  if (spec.kind === 'merge') setRefreshOf('collection', id, spec.of);
  if (spec.kind === 'digest' && analysisId) setRefreshOf('analysis', analysisId, spec.of);
  // A run whose readers failed in some parts ends well, and its question is still open.
  if (spec.kind === 'question' && storedAnalysis(id)?.status !== 'finished') return 'Part of the selection wasn’t read. Going on reads what is missing.';
  return null;
}

/** Takes a walk's collection into the chain, also one that broke off, with the selections that stand for the old walk's. */
export function completeWalk(step: StoredStep, spec: SpecOf<'walk'>, collectionId: Id): void {
  step.result = { kind: 'collection', id: collectionId };
  const unread = db.listChannels(collectionId).filter((c) => c.status === 'failed').length;
  if (unread > 0) step.notes = [...step.notes, `${countWords(unread, 'channel')} couldn’t be read; the page of the collection says why.`];
  const run = oldRun('collection_id', collectionId, 'walk');
  const walk = run?.walkSelectionId ?? run?.selectionId;
  if (spec.walkSelection && walk) step.made[spec.walkSelection.id] = walk;
  // It is made only when the walk has ended.
  if (spec.criteriaSelection && run?.selectionId && run.selectionId !== walk) step.made[spec.criteriaSelection.id] = run.selectionId;
}

/** Telegram as the walk asks it. A public name can have gone to another channel since, which isn't a seed. */
function telegramFor(seeds: Seed[], step: StoredStep): TelegramPort {
  return {
    ...mtprotoTelegram,
    async resolveSeed(username) {
      const seed = seeds.find((s) => s.username === username);
      try {
        const channel = await mtprotoTelegram.resolveSeed(username);
        if (seed?.tgId && channel.tgId !== seed.tgId) throw new Error(OTHER_CHANNEL);
        return channel;
      } catch (err) {
        step.notes = [...step.notes, `The seed channel “${seed?.title ?? username}” couldn’t be found again, so nothing starts from it. The log of the run says why.`];
        throw err;
      }
    },
  };
}

async function beginWalk(chain: Chain, step: StoredStep, spec: SpecOf<'walk'>): Promise<Begun> {
  if (!(await status()).authorized) return { error: 'Telegram is not connected. Connect it on the Setup page, then go on.' };
  const { plan } = spec;
  const own = plan.walkQuestion.own;
  const cfg = getConfig();
  const runId = createRun(
    chain.projectId,
    { planner: modelOf('planner', cfg), filter: modelOf('filter', cfg), writer: modelOf('writer', cfg), jev: plan.jev.model },
    plan.lookbackHours,
    snapshotsOf(plan),
    own,
    // Nothing follows the walk by itself: the chain starts the next step.
    { choice: NOTHING },
  );
  const collectionId = db.collectionOfRun(runId);
  const selectionId = db.selectionOfRun(runId);
  step.notes = [];
  step.result = { kind: 'collection', id: collectionId };
  // What the walk of another part has just asked isn't asked again.
  const also = [...(spec.of.also ?? []), ...chain.steps.flatMap((s) => (s !== step && s.spec.kind === 'walk' && s.result ? [s.result.id] : []))];
  setRefreshOf('collection', collectionId, { ...spec.of, ...(also.length ? { also } : {}) });
  if (spec.walkSelection) setRefreshOf('selection', selectionId, spec.walkSelection);
  const judged = plan.jev.enabled && !own ? (v: JevVerdict) => judgeAgain(v, plan.selection) : (v: JevVerdict) => v;
  runWalk(runId, async (ledger) => {
    const classify = reusingClassify({ collectionId, selectionId, brief: plan.walkQuestion.brief, jev: plan.jev, selectionVerdict: judged });
    const deps = { classify, selectionVerdict: judged, pause: sleep, ledger, runId } satisfies Partial<WalkDeps>;
    const walked = spec.channels
      ? await readSameChannels(spec.channels.list, spec.channels.edges, plan.walk, { ...deps, telegram: mtprotoTelegram })
      : await walkBubble(plan.seeds, plan.walk, { ...deps, telegram: telegramFor(plan.seeds, step) });
    if (walked.outcome === 'cancelled') return ledger.cancelled();
    await heldAtStop();
    db.finishWalk(runId);
    if (own) {
      const made = await makeCriteriaSelection(runId, selectionId, plan, ledger);
      if (made === null) return;
      if (spec.criteriaSelection) setRefreshOf('selection', made, spec.criteriaSelection);
    }
    ledger.done(selectionReady(ledger.stats));
  });
  return { run: runId };
}

function beginMerge(chain: Chain, spec: SpecOf<'merge'>): Begun {
  const sources = [];
  for (const { step: number, shortName } of spec.sources) {
    const { label, result } = chain.steps[number - 1]!;
    const row = result && collectionRow(result.id);
    if (!row) return { error: goneOf(label) };
    sources.push({ row, shortName });
  }
  return { run: startMerge(chain.projectId, sources) };
}

async function beginSelection(chain: Chain, step: StoredStep, spec: SpecOf<'selection'>): Promise<Begun> {
  const oldId = spec.of.id;
  const there = counterpart(chain, oldId);
  const state = there && db.selectionRecord(there)?.status;
  // One of a walk that ended well stands as it is, also where Jev gave no answer about some posts.
  const byWalk = chain.steps.some((s) => s.spec.kind === 'walk' && s.made[oldId] && s.runId && db.getRun(s.runId)?.status === 'done');
  if (state === 'finished' || (state === 'incomplete' && byWalk)) {
    step.result = { kind: 'selection', id: there! };
    return { done: true };
  }
  const collectionId = collectionMade(chain.steps)!;
  if (!collectionRow(collectionId)) return { error: goneOf(chain.steps.find((s) => s.result?.id === collectionId)!.label) };
  const made = spec.fromOldId ? counterpart(chain, spec.fromOldId) : null;
  // Of a merged collection, the walks' own selections belong to the parts and not to it.
  const parent = made && db.selectionRecord(made)?.collectionId === collectionId ? made : null;
  const from = [parent, db.walkOfCollection(collectionId)?.selectionId].find((id) => id && db.selectionRecord(id));
  const template = from ? null : templateSource(collectionId, undefined);
  if (template && !template.ok) return { error: template.error };
  const source = from ? readSource(from)! : template!.source;

  // An attempt that broke off left posts that nobody was asked about.
  const askAgain = there !== null;
  const plan = planSelection(source, spec.settings, askAgain);
  const price = await jevPrice(spec.settings.model);
  const { costUsd } = estimateAsk(source, plan, price);
  const asking = gate(step, { nowUsd: costUsd, nowHighUsd: costUsd });
  if (asking) return asking;

  const started = startSelection(source, spec.settings, { name: spec.name ?? undefined, price, askAgain });
  if (!started.ok) return { error: started.error };
  setRefreshOf('selection', started.selectionId, spec.of);
  step.made[oldId] = started.selectionId;
  return { run: started.runId };
}

async function beginComments(chain: Chain, step: StoredStep, spec: SpecOf<'comments'>): Promise<Begun> {
  const selectionId = counterpart(chain, spec.oldSelectionId);
  if (!selectionId || !db.selectionRecord(selectionId)) return { error: 'The selection of these comments is gone.' };
  // Its comments were fetched, and only Jev's answers are missing: they aren't fetched again.
  const before = step.runId ? db.getRun(step.runId)?.commentSetId : null;
  if (before && commentSetRecord(before)?.status === 'finished') {
    step.result = { kind: 'commentSet', id: before };
    const judging = startJudging(before);
    return judging.ok ? { run: judging.runId } : { done: true };
  }
  const nothing = (why: string): Begun => {
    step.notes = [`${why}, so there are no comments to fetch.`];
    return { done: true };
  };
  if (nothingKept(selectionId)) return nothing('The selection kept no post');
  const choice = { ...spec.choice };
  if (choice.posts === 'marked') {
    const wanted = new Set(spec.markedMessages);
    choice.marked = db.listPosts(selectionId, { stage: 'jev' }).filter((p) => wanted.has(`${p.channelTgId}:${p.msgId}`)).map((p) => p.id!);
    if (choice.marked.length === 0) return nothing('None of the posts you marked is in the new selection');
  }
  const { costUsd } = await costOfFetch(selectionId, choice);
  const asking = gate(step, { nowUsd: costUsd, nowHighUsd: costUsd });
  if (asking) return asking;
  const started = await startCommentFetch(selectionId, choice);
  return started.ok ? { run: started.runId } : { error: started.error };
}
