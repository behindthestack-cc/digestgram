// Writing the digest of a refresh: with the settings the old digest recorded, on the new selection.

import { getConfig } from '../config.js';
import * as db from '../db.js';
import { readerVerdicts } from '../db/analyses.js';
import { mustStillExist } from '../db/parts.js';
import { stageCounts } from '../db/selectionPosts.js';
import { digestReady, shapeDigest, survivorsOf, windowEndOf, writeDigestFrom, type DigestShape } from '../pipeline/digest.js';
import { standInVerdict } from '../pipeline/digestCorpus.js';
import { digestCost, digestPrices } from '../pipeline/digestEstimate.js';
import { mostOutputOf } from '../models/mostOutput.js';
import { writerRoom } from '../pipeline/digestLimits.js';
import { runJob } from '../runs.js';
import { checkForDigest, digestCheckUsd } from '../scopeCheck/ofCriteria.js';
import { recorded, type AnalysisSnapshot } from '../snapshot.js';
import { heldAtStop } from '../stop.js';
import { appVersion } from '../version.js';
import { DEFAULT_LENGTH, DIGEST_LENGTHS, type DigestLength } from '../../shared/digestLength.js';
import type { Assumed } from '../../shared/refresh.js';
import { digestSettings, type SnapshotField } from '../../shared/snapshotWords.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id, LlmVerdict, PostRecord, Project } from '../../shared/types.js';
import { plus } from './prices.js';
import { assumedOf, FROM } from './recordedOr.js';
import { counterpart, gate, nothingKept, projectOf, type Begun, type Chain } from './step.js';
import type { SpecOf, StoredStep } from './types.js';

const lengthOf = (old: AnalysisSnapshot | null): DigestLength => (old?.version === 3 ? valueOf(old.length) : undefined) ?? DEFAULT_LENGTH;

/** The config and project with what the old digest recorded in the place of today's values. */
function recordedSetup(old: AnalysisSnapshot | null, now: Project, length: DigestLength) {
  const cfg = structuredClone(getConfig());
  if (!old) return { cfg, owner: now };
  const { models, limits } = old;
  const llm = cfg.llm;
  llm.writerModel = valueOf(models.writer) ?? llm.writerModel;
  llm.proofread = valueOf(old.proofreading) ?? llm.proofread;
  llm.proofreadModel = valueOf(models.proofread) || llm.proofreadModel;
  llm.temperature = valueOf(limits.temperature) ?? llm.temperature;
  llm.writerMaxTokens = valueOf(limits.writerMaxTokens) ?? llm.writerMaxTokens;
  const inputChars = valueOf(limits.writerMaxInputChars);
  // The setting is that of a medium digest; the snapshot says what the length made of it.
  if (inputChars !== undefined) llm.writerMaxInputChars = inputChars / DIGEST_LENGTHS[length].inputShare;
  cfg.digest.sections = valueOf(limits.sectionIds) ?? cfg.digest.sections;
  const settings = { ...now.settings, language: valueOf(old.language) ?? now.settings.language };
  if (old.version === 3) {
    llm.readerModel = valueOf(old.models.reader) ?? llm.readerModel;
    cfg.analysis.partChars = Math.min(valueOf(old.limits.partChars) ?? cfg.analysis.partChars, cfg.analysis.partChars);
    const own = valueOf(old.ownInstructions);
    if (own !== undefined) settings.digestInstructions = own ? (valueOf(old.writerInstructions) ?? '') : '';
  }
  const owner: Project = {
    ...now,
    name: valueOf(old.projectName) ?? now.name,
    settings,
    brief: { ...now.brief, sections: valueOf(old.sections) ?? now.brief.sections, sourceNote: valueOf(old.sourceNote) ?? now.brief.sourceNote },
  };
  return { cfg, owner };
}

/** The efforts, which the shape takes from the app's settings of today. */
function withEfforts(shape: DigestShape, old: AnalysisSnapshot | null): DigestShape {
  const effort = valueOf(old?.reasoningEffort);
  const readers = old?.version === 3 ? valueOf(old.readerReasoningEffort) : undefined;
  return {
    ...shape,
    ...(effort === undefined ? {} : { effortForCall: () => effort }),
    snapshot: {
      ...shape.snapshot,
      ...(effort === undefined ? {} : { reasoningEffort: recorded(effort) }),
      ...(readers === undefined ? {} : { readerReasoningEffort: recorded(readers) }),
    },
  };
}

/** The settings of a digest that a user or the config chooses. The others are the app's own rules, and the window is the collection's. */
const CHOSEN = [
  'Length', 'Whose instructions to the writer', 'Writer model', 'Writer temperature', 'Model effort', 'Reader model', 'Reader effort', 'Characters per request to a reader',
  'Most characters for the writer', 'Longest answer, in tokens', 'Proofreading', 'Proofreading model', 'Sections when the project names none',
];

function assumedFor({ snapshot }: DigestShape, old: AnalysisSnapshot | null): Assumed[] {
  const fields = (of: AnalysisSnapshot): SnapshotField[] => [
    { label: 'Language', value: of.language },
    { label: 'Sections', value: of.sections, format: (v: string[]) => v },
    { label: 'Note on the sources', value: of.sourceNote },
    ...digestSettings(of).filter((f) => CHOSEN.includes(f.label)),
  ];
  const before = new Map((old ? fields(old) : []).map((f) => [f.label, f.value]));
  return assumedOf(
    fields(snapshot).map((f) => {
      const was = before.get(f.label);
      if (was && was.origin !== 'unknown') return { ...f, value: was };
      return { ...f, value: { origin: 'reconstructed', reconstructed: valueOf(f.value), from: FROM.digest } };
    }),
  );
}

/** What a digest of this selection is written with, by what the old one recorded, and what it costs. */
export async function digestFor(selectionId: Id, old: AnalysisSnapshot | null, projectId: Id) {
  const selection = db.selectionRecord(selectionId)!;
  const length = lengthOf(old);
  const { cfg, owner } = recordedSetup(old, projectOf(projectId), length);
  const snapshot = db.selectionSnapshot(selectionId);
  const modelMaxOutput = await mostOutputOf(cfg.llm.writerModel);
  const shaped = shapeDigest({
    project: owner,
    cfg,
    criteria: {
      topicStatement: valueOf(snapshot?.criteria.topicStatement),
      coverage: valueOf(snapshot?.criteria.coverage),
      filterRules: valueOf(snapshot?.criteria.filterRules),
    },
    since: db.collectionSnapshot(selection.collectionId)?.window.sinceUnix ?? { origin: 'unknown' },
    windowEnd: windowEndOf(selection.collectionId),
    jev: snapshot?.jev.model ?? { origin: 'unknown' },
    length,
    modelMaxOutput,
  });
  const shape = withEfforts(shaped, old);
  const prices = await digestPrices(cfg);
  const range = (posts: PostRecord[]) =>
    digestCost(cfg, prices, { snapshot: shape.snapshot, length, instructions: shape.writerInstructions, room: writerRoom(cfg, length, modelMaxOutput), posts });
  return { cfg, shape, selection, range, assumed: assumedFor(shape, old) };
}

/** What readers said in an attempt that broke off, which isn't paid for again. A post that got only its first words was not read. */
function saidBefore(analysisId: Id, posts: PostRecord[]): Map<number, LlmVerdict> {
  const texts = new Map(posts.map((p) => [p.id!, p.text]));
  return new Map([...readerVerdicts(analysisId)].filter(([id, v]) => texts.has(id) && JSON.stringify(v) !== JSON.stringify(standInVerdict(texts.get(id)!))));
}

export async function beginDigest(chain: Chain, step: StoredStep, spec: SpecOf<'digest'>): Promise<Begun> {
  const selectionId = counterpart(chain, spec.oldSelectionId);
  if (!selectionId || !db.selectionRecord(selectionId)) return { error: 'The selection of this digest is gone.' };
  if (nothingKept(selectionId)) {
    step.notes = ['The selection kept no post, so there is nothing to write a digest from.'];
    return { done: true };
  }
  const { cfg, shape, selection, range } = await digestFor(selectionId, spec.snapshot, chain.projectId);
  const earlier = step.runId ? db.getRun(step.runId)?.analysisId : null;
  const survivors = await survivorsOf(selectionId);
  // It can be deleted while they are read, and then nothing below says so in words.
  mustStillExist('selection', selectionId);
  const known = earlier ? saidBefore(earlier, survivors) : undefined;

  const cost = range(survivors);
  const check = await digestCheckUsd(selectionId);
  await heldAtStop();
  const asking = gate(step, { nowUsd: plus(cost.costUsd, check), nowHighUsd: plus(cost.costHighUsd, check) });
  if (asking) return asking;

  const stats = db.emptyStats();
  stats.appVersion = appVersion();
  stats.models = { planner: '', filter: cfg.llm.filterModel, writer: cfg.llm.writerModel, jev: shape.jevModel ?? '' };
  stats.funnel.postsFetched = stageCounts(selectionId).read;
  stats.funnel.postsAfterJev = survivors.length;
  stats.funnel.channelsFetched = db.listChannels(selection.collectionId).filter((c) => ['fetched', 'gated_out', 'expanded'].includes(c.status)).length;
  const { collectionId } = selection;
  const runId = db.createDigestRun({ projectId: chain.projectId, collectionId, selectionId, stats });
  runJob(runId, async (ledger) => {
    const digestId = await writeDigestFrom({ startCheck: checkForDigest, runId, collectionId, selectionId, shape, ledger, cancelled: () => ledger.cancelRequested(), known });
    if (digestId === null) ledger.cancelled();
    else ledger.done(digestReady(ledger.stats), { digestId });
  });
  return { run: runId };
}
