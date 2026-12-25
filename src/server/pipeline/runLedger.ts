import { keepNoteOfRun } from '../scopeCheck/linked.js';
import { DEFAULT_LENGTH, type DigestLength } from '../../shared/digestLength.js';
import * as db from '../db.js';
import { checksToStart, closeChecksToStart, namedJob } from '../db/runChecks.js';
import { publish } from '../events.js';
import { formatUsd } from '../util.js';
import { appVersion } from '../version.js';
import type { Usage } from '../llm.js';
import type { GateResult } from './expansionGate.js';
import { countWords } from '../../shared/words.js';
import type { RunThen } from '../../shared/thenRun.js';
import type { UsingJob } from '../../shared/deletion.js';
import type { ChannelRecord, Id, RunEvent, RunPhase, RunStats, RunSummary } from '../../shared/types.js';

/**
 * The run ledger: the run's observable record (stats, channel rows, event
 * stream, terminal state). One ledger per run. The run orchestrator reports to
 * it and reads the stats only through the read-only `stats` view.
 */

/** A channel as the ledger needs to record it. */
export interface LedgerNode {
  channel: {
    tgId: string;
    username: string | null;
    title: string;
    about: string | null;
    participants: number | null;
  };
  depth: number;
  discoveredVia: string | null;
}

type RunKind = RunSummary['kind'];

type DeepReadonly<T> = { readonly [K in keyof T]: DeepReadonly<T[K]> };
export type RunStatsView = DeepReadonly<RunStats>;

/** A gate result that kept the channel from expanding (it carries a reason). */
export type GateOutcome = Extract<GateResult, { expand: false }>;
/** What the ledger stores of any gate result. */
export type GateScore = Pick<GateResult, 'score' | 'stats'>;

const PHASE_LABEL: Record<RunPhase, string> = {
  queued: 'Queued',
  resolve_seeds: 'Resolving seed channels',
  crawl: 'Walking the bubble',
  jev: 'Classifying posts with Jev',
  llm_filter: 'Filtering with a language model',
  write: 'Writing the digest',
  proofread: 'Proofreading the digest',
  render: 'Rendering the document',
  select: 'Judging the stored posts',
  read: 'Reading the posts',
  comments: 'Fetching comments',
  judge: 'Judging comments with Jev',
  reconcile: 'Writing the answer',
  merge: 'Merging the collections',
  combine: 'Combining the selections',
  done: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

/** What a run of comments did: a fetch, which may have judged too, or a judgement alone. */
function commentsDone({ comments, judging }: RunStats): string {
  const judged = judging ? `${(judging.done - judging.without).toLocaleString('en-US')} of ${countWords(judging.comments, 'comment')}` : null;
  if (!comments) return `Jev judged ${judged}`;
  return `Comments fetched: ${countWords(comments.read, 'comment')}, ${countWords(comments.done, 'post')} done${judged ? `; Jev judged ${judged}` : ''}`;
}

/** The terminal event each end status publishes. */
const END_EVENT: Record<
  'done' | 'failed' | 'cancelled',
  { type: RunEvent['type']; level: RunEvent['level']; message: (stats: RunStats, error: string | null, kind: RunKind) => string }
> = {
  done: {
    type: 'done',
    level: 'success',
    message: (stats, _error, kind) =>
      kind === 'selection' || (kind === 'walk' && stats.thenRun)
        ? `Selection ready: ${stats.funnel.postsAfterJev} of ${stats.funnel.postsFetched} posts kept`
        : kind === 'combine'
        ? `Selection ready: ${countWords(stats.combine!.posts ?? 0, 'post')} in the combination`
        : kind === 'merge'
        ? `Collections merged: ${countWords(stats.merge!.posts ?? 0, 'post')} from ${countWords(stats.merge!.channels ?? 0, 'channel')}`
        : kind === 'question' && !stats.reading
          ? 'The answer is written'
          : kind === 'question' || kind === 'trial'
          ? `${stats.reading!.postsRead} of ${stats.reading!.posts} posts read, ${stats.reading!.findings} findings`
          : kind === 'comments'
          ? commentsDone(stats)
          : kind === 'scope_check'
          ? 'The scope check is done'
          : `Digest ready (${stats.funnel.postsInDigest} posts from ${stats.funnel.channelsFetched} channels)`,
  },
  failed: { type: 'error', level: 'error', message: (_stats, error) => error ?? 'Run failed' },
  cancelled: { type: 'error', level: 'warn', message: () => 'Run cancelled' },
};

const cancelRequests = new Set<Id>();

/** The runs whose jobs this server is doing, oldest first. */
const going = new Set<Id>();

/**
 * The job that this server is doing in a project; null when there is none. A run that is only stored
 * as running, because its server was stopped, is no job and keeps no project from being deleted.
 */
export function jobGoingIn(projectId: Id): UsingJob | null {
  for (const runId of going) {
    const run = db.getRun(runId);
    if (run?.projectId === projectId && run.status === 'running') return namedJob({ runId, kind: run.kind });
  }
  return null;
}

export const INTERRUPTED_MESSAGE = 'The server stopped during this run.';

/**
 * Mark every run that says it is running as failed. Only for the start of the server, before it
 * takes requests: such a run is then one that an earlier server was stopped under. While another
 * program has the database open, it may be that of a living server, and nothing is changed.
 */
export function failInterruptedRuns(): void {
  if (db.runningRunIds().length === 0 && !checksToStart()) return;
  // Asked again inside: only now can no other server add or finish a run.
  const alone = db.withDatabaseToItself(() => {
    db.runningRunIds().forEach(markInterrupted);
    closeChecksToStart('The server stopped before the check could start.');
  });
  if (!alone) {
    console.log(
      'Another program has the database open, so runs that say they are running were left as they are. ' +
        'They are marked as failed at a start when nothing else has it open.',
    );
  }
}

/** The events and the end of a failed run, without a finish time or duration: nobody knows when it stopped. */
function markInterrupted(runId: Id): void {
  const stats = db.getRun(runId)!.stats;
  publish(runId, { type: 'error', level: 'error', message: INTERRUPTED_MESSAGE });
  db.updateRun(runId, { status: 'failed', phase: 'failed', error: INTERRUPTED_MESSAGE });
  publishEnd(runId, 'failed', stats, INTERRUPTED_MESSAGE, null);
}

function publishEnd(runId: Id, status: keyof typeof END_EVENT, stats: RunStats, error: string | null, digestId: Id | null): void {
  // What a question or a digest needs of its check stays with it (#148).
  if (stats.scopeCheckId) keepNoteOfRun(runId);
  const end = END_EVENT[status];
  const kind = db.getRun(runId)?.kind ?? 'walk';
  publish(runId, { type: end.type, level: end.level, message: end.message(stats, error, kind), data: { digestId, stats } });
}

/** Record a cancel request for a run. */
export function cancelRun(runId: Id): void {
  cancelRequests.add(runId);
}

/** Create the run row with its initial stats (empty stats plus the models). */
export function createRun(
  projectId: Id,
  models: RunStats['models'],
  lookbackHours?: number,
  snapshots?: db.RunSnapshots,
  ownWalkTopic?: boolean,
  thenRun?: RunThen,
): Id {
  const stats = db.emptyStats();
  stats.models = models;
  if (lookbackHours !== undefined) stats.lookbackHours = lookbackHours;
  stats.appVersion = appVersion();
  if (thenRun) stats.thenRun = thenRun;
  return db.createRun(projectId, stats, snapshots, ownWalkTopic);
}

export interface RunLedger {
  /** Read-only live view of the stats the ledger mutates. */
  readonly stats: RunStatsView;
  phase(p: RunPhase): void;

  discovered(node: LedgerNode): void;
  read(node: LedgerNode, counts: { postsFetched: number; postsAfterPrefilter: number }): void;
  readFailed(node: LedgerNode, reason: string): void;
  gatedOut(node: LedgerNode, gate: GateOutcome): void;
  /** Stored as `gated_out` but not counted as gated out in the funnel. */
  expansionRefused(node: LedgerNode, gate: GateScore, reason: string): void;
  expanded(node: LedgerNode, gate: GateScore): void;
  judgedAtLastLevel(node: LedgerNode, gate: GateScore): void;

  /** Writes `depthReached` (keeps the deepest). */
  levelStarted(depth: number): void;
  /** Adds to `funnel.postsAfterJev`. */
  survived(n: number): void;
  /** The readers of a digest begin: what there is to read. Sets `reading` and `funnel.postsAfterLlm`. */
  readingStarted(posts: number, parts: number, reader: string): void;
  /** The note on posts that weren't read. */
  unread(note: string): void;
  /** Sets `funnel.postsInDigest`, `postsInFull` and `postsAsGist`. */
  writerSelection(full: number, gists: number, length?: DigestLength): void;

  /** What a merge made. Sets `stats.merge`. */
  merged(posts: number, channels: number): void;
  /** What a combination of two selections made (#160). */
  combined(made: { posts?: number; kept?: number; merged?: boolean }): void;

  /** The counts of a job that made a selection: the posts it read, those past the prefilter, and those it kept. */
  selectionMade(counts: { read: number; afterPrefilter: number; kept: number }): void;

  /**
   * The walk is done and the criteria are asked next: keeps the walk's numbers apart, so that the
   * funnel counts what the criteria keep from here on.
   */
  criteriaAsked(estimate: RunStats['estimate']): void;
  /** Sets `funnel.postsAfterJev` to what the criteria keep, so far or in the end. */
  criteriaKept(n: number): void;

  /** How far a fetch of comments is. Sets `stats.comments`. */
  commentsFetched(progress: NonNullable<RunStats['comments']>): void;

  /** How far Jev is with the comments, and which model is asked. Sets `stats.judging`. */
  commentsJudged(progress: NonNullable<RunStats['judging']>, model: string): void;

  /** Adds one part of a question's reading to `stats.reading`. */
  partRead(posts: number, failed: number, findings: number): void;

  chargeJev(calls: number, usage: Usage): void;
  chargeChat(calls: number, usage: Usage): void;

  event(type: RunEvent['type'], level: RunEvent['level'], message: string, data?: Record<string, unknown>): void;
  checkpoint(): void;
  cancelRequested(): boolean;

  /** The question that the run started on its selection. */
  followedBy(runId: Id, analysisId: Id): void;

  done(digestId: Id | null): void;
  fail(message: string): void;
  cancelled(): void;
  release(): void;
}

/** Open the ledger of an existing run; the duration clock starts now. */
export function openRunLedger(runId: Id): RunLedger {
  const stats: RunStats = db.getRun(runId)?.stats ?? db.emptyStats();
  const startedAt = Date.now();
  going.add(runId);
  const collectionId = db.collectionOfRun(runId);

  const emit: RunLedger['event'] = (type, level, message, data) => publish(runId, { type, level, message, data });

  const saveChannel = (node: LedgerNode, patch: Partial<ChannelRecord> & { status: ChannelRecord['status'] }) => {
    const record: ChannelRecord = {
      tgId: node.channel.tgId,
      username: node.channel.username,
      title: node.channel.title,
      about: node.channel.about,
      participants: node.channel.participants,
      depth: node.depth,
      discoveredVia: node.discoveredVia,
      status: patch.status,
      score: patch.score ?? null,
      reason: patch.reason ?? null,
      stats: patch.stats ?? db.emptyChannelStats(),
    };
    db.upsertChannel(collectionId, record);
    emit('channel', 'info', `${record.title} — ${record.status}`, {
      tgId: record.tgId,
      title: record.title,
      username: record.username,
      depth: record.depth,
      status: record.status,
      score: record.score,
      reason: record.reason,
      stats: record.stats,
      participants: record.participants,
    });
  };

  const finish = (status: 'done' | 'failed' | 'cancelled', digestId: Id | null, error: string | null = null): void => {
    stats.finishedAt = new Date().toISOString();
    stats.durationMs = Date.now() - startedAt;
    // A walk that failed or was cancelled ended its reading now; a finished one noted it already.
    if (db.getRun(runId)?.kind === 'walk') db.noteReadEnded(collectionId);
    db.updateRun(runId, { status, phase: status, stats, error, digestId });
    publishEnd(runId, status, stats, error, digestId);
  };

  return {
    stats,
    phase(p) {
      db.updateRun(runId, { phase: p });
      emit('phase', 'info', PHASE_LABEL[p], { phase: p });
    },

    discovered(node) {
      stats.funnel.channelsDiscovered++;
      saveChannel(node, { status: 'queued' });
    },
    read(node, counts) {
      const channelStats = db.emptyChannelStats();
      channelStats.postsFetched = counts.postsFetched;
      channelStats.postsAfterPrefilter = counts.postsAfterPrefilter;
      stats.funnel.postsFetched += counts.postsFetched;
      stats.funnel.postsAfterPrefilter += counts.postsAfterPrefilter;
      stats.funnel.channelsFetched++;
      saveChannel(node, { status: 'fetched', stats: channelStats });
    },
    readFailed(node, reason) {
      saveChannel(node, { status: 'failed', reason });
    },
    gatedOut(node, gate) {
      stats.funnel.channelsGatedOut++;
      saveChannel(node, { status: 'gated_out', score: gate.score, stats: gate.stats, reason: gate.reason });
    },
    expansionRefused(node, gate, reason) {
      saveChannel(node, { status: 'gated_out', score: gate.score, stats: gate.stats, reason });
    },
    expanded(node, gate) {
      stats.funnel.channelsExpanded++;
      saveChannel(node, { status: 'expanded', score: gate.score, stats: gate.stats });
    },
    judgedAtLastLevel(node, gate) {
      saveChannel(node, { status: 'fetched', score: gate.score, stats: gate.stats });
    },

    merged(posts, channels) {
      if (stats.merge) stats.merge = { ...stats.merge, posts, channels };
    },
    combined({ posts, kept, merged }) {
      if (merged !== undefined) stats.combine = { ...stats.combine!, merged };
      if (posts === undefined || kept === undefined) return;
      stats.combine = { ...stats.combine!, posts: kept };
      Object.assign(stats.funnel, { postsFetched: posts, postsAfterPrefilter: posts, postsAfterJev: kept });
    },

    levelStarted(depth) {
      stats.depthReached = Math.max(stats.depthReached, depth);
    },
    survived(n) {
      stats.funnel.postsAfterJev += n;
    },
    readingStarted(posts, parts, reader) {
      stats.models.reader = reader;
      stats.reading = { posts, postsRead: 0, parts, partsFailed: 0, findings: 0 };
      stats.funnel.postsAfterLlm = posts;
    },
    unread(note) {
      stats.reading!.note = note;
    },
    writerSelection(full, gists, length) {
      if (length && length !== DEFAULT_LENGTH) stats.digestLength = length;
      stats.funnel.postsInDigest = full + gists;
      stats.funnel.postsInFull = full;
      stats.funnel.postsAsGist = gists;
    },

    selectionMade({ read, afterPrefilter, kept }) {
      stats.funnel.postsFetched = read;
      stats.funnel.postsAfterPrefilter = afterPrefilter;
      stats.funnel.postsAfterJev = kept;
    },

    criteriaAsked(estimate) {
      if (!stats.walkTopic) throw new Error('This run has no walk topic of its own.');
      const { jevCalls, jevInputTokens, jevCostUsd } = stats.cost;
      stats.walkTopic.asked = { kept: stats.funnel.postsAfterJev, jevCalls, jevInputTokens, jevCostUsd };
      stats.funnel.postsAfterJev = 0;
      stats.estimate = estimate;
      db.updateRun(runId, { stats });
    },
    criteriaKept(n) {
      stats.funnel.postsAfterJev = n;
    },

    commentsFetched(progress) {
      stats.comments = progress;
    },
    commentsJudged(progress, model) {
      stats.judging = progress;
      stats.models.jev = model;
    },

    partRead(posts, failed, findings) {
      const reading = stats.reading!;
      reading.postsRead += posts;
      reading.partsFailed += failed;
      reading.findings += findings;
    },

    chargeJev(calls, usage) {
      stats.cost.jevCalls += calls;
      stats.cost.jevInputTokens += usage.inputTokens;
      stats.cost.jevCostUsd += usage.costUsd;
      stats.cost.totalUsd = stats.cost.jevCostUsd + stats.cost.chatCostUsd;
    },
    chargeChat(calls, usage) {
      stats.cost.chatCalls += calls;
      stats.cost.chatInputTokens += usage.inputTokens;
      stats.cost.chatOutputTokens += usage.outputTokens;
      stats.cost.chatCostUsd += usage.costUsd;
      stats.cost.totalUsd = stats.cost.jevCostUsd + stats.cost.chatCostUsd;
    },

    event: emit,
    checkpoint() {
      db.updateRun(runId, { stats });
    },
    cancelRequested: () => cancelRequests.has(runId),

    followedBy(questionRunId, analysisId) {
      stats.thenRun = { ...stats.thenRun!, runId: questionRunId, analysisId };
    },

    done(digestId) {
      // A fetch of comments asks no model.
      if (!stats.comments || stats.judging || stats.cost.totalUsd > 0) emit('cost', 'info', `Total cost ${formatUsd(stats.cost.totalUsd)}`, { cost: stats.cost });
      finish('done', digestId);
    },
    fail(message) {
      emit('error', 'error', message);
      finish('failed', null, message);
    },
    cancelled() {
      finish('cancelled', null);
    },
    release() {
      cancelRequests.delete(runId);
      going.delete(runId);
    },
  };
}
