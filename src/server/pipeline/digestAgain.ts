// Writing a digest again with the models and settings that an earlier one recorded, and with what its
// readers already said: a refresh does this, and so does continuing a digest that was stopped.

import { effortSent, onSubscription, spentWithBefore } from '../../shared/subscription.js';
import { getConfig } from '../config.js';
import * as db from '../db.js';
import { readerVerdicts } from '../db/analyses.js';
import { stageCounts } from '../db/selectionPosts.js';
import { digestReady, shapeDigest, windowEndOf, writeDigestFrom, type DigestJob, type DigestShape, type ShapeInput } from './digest.js';
import { standInVerdict } from './digestCorpus.js';
import { digestCost, digestPrices } from './digestEstimate.js';
import { mostOutputOf } from '../models/mostOutput.js';
import { digestModels, writerRoom, type DigestModels } from './digestLimits.js';
import { modelOf, namedModel } from '../models/roles.js';
import { runJob } from '../runs.js';
import { recorded, type AnalysisSnapshot } from '../snapshot.js';
import { appVersion } from '../version.js';
import { DEFAULT_LENGTH, DIGEST_LENGTHS, type DigestLength } from '../../shared/digestLength.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id, LlmVerdict, PostRecord, Project, RunSummary } from '../../shared/types.js';

const lengthOf = (old: AnalysisSnapshot | null): DigestLength => (old?.version === 3 ? valueOf(old.length) : undefined) ?? DEFAULT_LENGTH;

/** The config and project with what the old digest recorded in the place of today's values. */
function recordedSetup(old: AnalysisSnapshot | null, now: Project, length: DigestLength) {
  const cfg = structuredClone(getConfig());
  if (!old) return { cfg, owner: now };
  const { limits } = old;
  const llm = cfg.llm;
  llm.proofread = valueOf(old.proofreading) ?? llm.proofread;
  llm.temperature = valueOf(limits.temperature) ?? llm.temperature;
  llm.writerMaxTokens = valueOf(limits.writerMaxTokens) ?? llm.writerMaxTokens;
  const inputChars = valueOf(limits.writerMaxInputChars);
  // The setting is that of a medium digest; the snapshot says what the length made of it.
  if (inputChars !== undefined) llm.writerMaxInputChars = inputChars / DIGEST_LENGTHS[length].inputShare;
  cfg.digest.sections = valueOf(limits.sectionIds) ?? cfg.digest.sections;
  const settings = { ...now.settings, language: valueOf(old.language) ?? now.settings.language };
  if (old.version === 3) {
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

/** The models the old digest recorded, at their source, whatever the switch says; else those of today. */
export function recordedModels(old: AnalysisSnapshot | null, cfg: ReturnType<typeof getConfig>): DigestModels {
  const now = digestModels(cfg);
  if (!old) return now;
  const writer = valueOf(old.models.writer) ?? now.writer;
  // What an old digest didn't record, such as its reader before 0.6.0, is today's at its writer's source, so that it doesn't mix two.
  const others = onSubscription(writer) ? now : { reader: namedModel('reader', cfg), proofread: namedModel('proofreader', cfg) };
  return {
    writer,
    reader: (old.version === 3 ? valueOf(old.models.reader) : undefined) ?? others.reader,
    proofread: valueOf(old.models.proofread) || others.proofread,
  };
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
      ...(effort === undefined ? {} : { reasoningEffort: recorded(effortSent(shape.models.writer, effort)) }),
      ...(readers === undefined ? {} : { readerReasoningEffort: recorded(effortSent(shape.models.reader, readers)) }),
    },
  };
}

/** What a digest of this selection is written with, by what the old one recorded, and what it costs. `asked` is what the selection asked of its posts. */
export async function shapeAgain(selectionId: Id, old: AnalysisSnapshot | null, project: Project, asked: Pick<ShapeInput, 'criteria' | 'jev'> & { models?: DigestModels }) {
  const selection = db.selectionRecord(selectionId)!;
  const length = lengthOf(old);
  const { cfg, owner } = recordedSetup(old, project, length);
  const models = asked.models ?? recordedModels(old, cfg);
  const modelMaxOutput = await mostOutputOf(models.writer);
  const shaped = shapeDigest({
    models,
    project: owner,
    cfg,
    criteria: asked.criteria,
    jev: asked.jev,
    since: db.collectionSnapshot(selection.collectionId)?.window.sinceUnix ?? { origin: 'unknown' },
    windowEnd: windowEndOf(selection.collectionId),
    length,
    modelMaxOutput,
  });
  const shape = withEfforts(shaped, old);
  const prices = await digestPrices(models);
  const range = (posts: PostRecord[], unread?: PostRecord[]) =>
    digestCost(cfg, prices, { snapshot: shape.snapshot, length, instructions: shape.writerInstructions, room: writerRoom(cfg, length, modelMaxOutput), posts, unread });
  return { cfg, shape, selection, range };
}

/** What readers said in an attempt that broke off, which isn't paid for again. A post that got only its first words was not read. */
export function saidBefore(analysisId: Id, posts: PostRecord[]): Map<number, LlmVerdict> {
  const texts = new Map(posts.map((p) => [p.id!, p.text]));
  return new Map([...readerVerdicts(analysisId)].filter(([id, v]) => texts.has(id) && JSON.stringify(v) !== JSON.stringify(standInVerdict(texts.get(id)!))));
}

/** Starts the run that writes the digest from the selection; `known` holds what needn't be read again. */
export function startDigestRun({ projectId, selectionId, cfg, shape, survivors, known, startCheck, earlier }: {
  projectId: Id;
  selectionId: Id;
  cfg: ReturnType<typeof getConfig>;
  shape: DigestShape;
  survivors: PostRecord[];
  known?: Map<number, LlmVerdict>;
  startCheck: DigestJob['startCheck'];
  /** The run whose attempt this one goes on from. */
  earlier?: RunSummary | null;
}): Id {
  const { collectionId } = db.selectionRecord(selectionId)!;
  const stats = db.emptyStats();
  stats.appVersion = appVersion();
  if (earlier?.analysisId) stats.continues = { runId: earlier.id, ...spentWithBefore(earlier.stats) };
  stats.models = { planner: '', filter: modelOf('filter', cfg), writer: shape.models.writer, jev: shape.jevModel ?? '' };
  stats.depthReached = earlier?.stats.depthReached ?? 0;
  stats.funnel.postsFetched = stageCounts(selectionId).read;
  stats.funnel.postsAfterJev = survivors.length;
  stats.funnel.channelsFetched = db.listChannels(collectionId).filter((c) => ['fetched', 'gated_out', 'expanded'].includes(c.status)).length;
  const runId = db.createDigestRun({ projectId, collectionId, selectionId, stats });
  runJob(runId, async (ledger) => {
    const digestId = await writeDigestFrom({ startCheck, runId, collectionId, selectionId, shape, ledger, cancelled: () => ledger.cancelRequested(), known });
    if (digestId === null) ledger.cancelled();
    else ledger.done(digestReady(ledger.stats), { digestId });
  });
  return runId;
}
