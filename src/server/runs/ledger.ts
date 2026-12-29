import { namedJob } from '../db/runChecks.js';
import { emptyStats, getRun, updateRun } from '../db/runs.js';
import { publish } from './events.js';
import { serverIsStopping } from '../stop.js';
import { priceWords } from '../../shared/subscription.js';
import { formatUsd } from '../util.js';
import type { Usage } from '../llm.js';
import type { UsingJob } from '../../shared/deletion.js';
import type { Id, RunEvent, RunPhase, RunStats } from '../../shared/types.js';

/**
 * The run ledger: the run's observable record (stats, event stream, terminal state). One ledger per
 * run. A job reports to it, reads the stats only through the read-only `stats` view and changes them
 * only through `count`.
 */

type DeepReadonly<T> = { readonly [K in keyof T]: DeepReadonly<T[K]> };
export type RunStatsView = DeepReadonly<RunStats>;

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

/** The terminal event each end status publishes. */
const END_EVENT: Record<'done' | 'failed' | 'cancelled', Pick<RunEvent, 'type' | 'level'>> = {
  done: { type: 'done', level: 'success' },
  failed: { type: 'error', level: 'error' },
  cancelled: { type: 'error', level: 'warn' },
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
    const run = getRun(runId);
    if (run?.projectId === projectId && run.status === 'running') return namedJob({ runId, kind: run.kind });
  }
  return null;
}

/** The end event of a run whose row already says that it has ended. */
export function publishEnd(runId: Id, status: keyof typeof END_EVENT, message: string, stats: RunStats, digestId: Id | null): void {
  publish(runId, { ...END_EVENT[status], message, data: { digestId, stats } });
}

/** Takes a cancel request for a run whose job this server is doing, and says whether it did. */
export function cancelRun(runId: Id): boolean {
  if (!going.has(runId)) return false;
  cancelRequests.add(runId);
  return true;
}

export interface RunLedger {
  /** Read-only live view of the stats the ledger mutates. */
  readonly stats: RunStatsView;
  /** The only way to change the counts; stores nothing. */
  count(change: (stats: RunStats) => void): void;
  phase(p: RunPhase): void;

  chargeJev(calls: number, usage: Usage): void;
  chargeChat(calls: number, usage: Usage): void;

  event(type: RunEvent['type'], level: RunEvent['level'], message: string, data?: Record<string, unknown>): void;
  checkpoint(): void;
  cancelRequested(): boolean;

  /** Ends the run with `said` as the message of its end event, the total cost told before it unless `cost` is false. */
  done(said: string, more?: { digestId?: Id; cost?: boolean }): void;
  fail(message: string): void;
  cancelled(): void;
}

/** The ledger of the frame, which alone releases it. */
export interface OpenLedger extends RunLedger {
  release(): void;
}

/** What a job does at the end of its run, beyond the record. */
export interface Around {
  /** Before the row says that the run has ended. */
  ending?(): void;
  /** After the row says that the run has ended, before the event that does. */
  ended?(): void;
  /** The console gets the whole error of a run that couldn't be ended, not its message alone. */
  printWholeCrash?: true;
}

/** Open the ledger of an existing run; the duration clock starts now. */
export function openRunLedger(runId: Id, around: Around = {}): OpenLedger {
  const stats: RunStats = getRun(runId)?.stats ?? emptyStats();
  const startedAt = Date.now();
  going.add(runId);
  const emit: RunLedger['event'] = (type, level, message, data) => publish(runId, { type, level, message, data });

  const finish = (status: 'done' | 'failed' | 'cancelled', said: string, digestId: Id | null = null, error: string | null = null): void => {
    stats.finishedAt = new Date().toISOString();
    stats.durationMs = Date.now() - startedAt;
    // Before the row: closing it closes the collection too, and what is noted of it isn't stored after that.
    around.ending?.();
    updateRun(runId, { status, phase: status, stats, error, digestId });
    // Before the event: a page may ask for a check's note as soon as it sees it.
    around.ended?.();
    publishEnd(runId, status, said, stats, digestId);
  };

  return {
    stats,
    count(change) {
      change(stats);
    },
    phase(p) {
      updateRun(runId, { phase: p });
      emit('phase', 'info', PHASE_LABEL[p], { phase: p });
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
      if (usage.subscriptionTokens) stats.cost.subscriptionTokens = (stats.cost.subscriptionTokens ?? 0) + usage.subscriptionTokens;
      stats.cost.totalUsd = stats.cost.jevCostUsd + stats.cost.chatCostUsd;
    },

    event: emit,
    checkpoint() {
      updateRun(runId, { stats });
    },
    cancelRequested: () => cancelRequests.has(runId),

    // Once the server is stopping no run ends: the next start marks it (failRunningRuns).
    done(said, more) {
      if (serverIsStopping()) return;
      if (more?.cost !== false) emit('cost', 'info', `Total cost ${priceWords(stats.cost.totalUsd, stats.cost.subscriptionTokens, formatUsd)}`, { cost: stats.cost });
      finish('done', said, more?.digestId ?? null);
    },
    fail(message) {
      if (serverIsStopping()) return;
      emit('error', 'error', message);
      finish('failed', message, null, message);
    },
    cancelled() {
      if (serverIsStopping()) return;
      finish('cancelled', 'Run cancelled');
    },
    release() {
      cancelRequests.delete(runId);
      going.delete(runId);
    },
  };
}
