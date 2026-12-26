// What the record of a walk needs beyond that of any run.

import { emptyChannelStats, upsertChannel } from '../db/collections.js';
import { collectionOfRun, createRun as storeRun, emptyStats, type RunSnapshots } from '../db/runs.js';
import type { RunLedger } from '../runs.js';
import { appVersion } from '../version.js';
import type { GateResult } from './expansionGate.js';
import type { RunThen } from '../../shared/thenRun.js';
import type { ChannelRecord, Id, RunStats } from '../../shared/types.js';

/** Create the run row with its initial stats (empty stats plus the models). */
export function createRun(
  projectId: Id,
  models: RunStats['models'],
  lookbackHours?: number,
  snapshots?: RunSnapshots,
  ownWalkTopic?: boolean,
  thenRun?: RunThen,
): Id {
  const stats = emptyStats();
  stats.models = models;
  if (lookbackHours !== undefined) stats.lookbackHours = lookbackHours;
  stats.appVersion = appVersion();
  if (thenRun) stats.thenRun = thenRun;
  return storeRun(projectId, stats, snapshots, ownWalkTopic);
}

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

/** A gate result that kept the channel from expanding (it carries a reason). */
export type GateOutcome = Extract<GateResult, { expand: false }>;
/** What the ledger stores of any gate result. */
export type GateScore = Pick<GateResult, 'score' | 'stats'>;

export interface WalkLedger extends RunLedger {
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

  /**
   * The walk is done and the criteria are asked next: keeps the walk's numbers apart, so that the
   * funnel counts what the criteria keep from here on.
   */
  criteriaAsked(estimate: RunStats['estimate']): void;
  /** Sets `funnel.postsAfterJev` to what the criteria keep, so far or in the end. */
  criteriaKept(n: number): void;
}

/** The ledger of a walk, on the ledger of its run. */
export function walkLedger(ledger: RunLedger, runId: Id): WalkLedger {
  const collectionId = collectionOfRun(runId);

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
      stats: patch.stats ?? emptyChannelStats(),
    };
    upsertChannel(collectionId, record);
    ledger.event('channel', 'info', `${record.title} — ${record.status}`, {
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

  return {
    ...ledger,
    discovered(node) {
      ledger.count((stats) => {
        stats.funnel.channelsDiscovered++;
      });
      saveChannel(node, { status: 'queued' });
    },
    read(node, counts) {
      const channelStats = emptyChannelStats();
      channelStats.postsFetched = counts.postsFetched;
      channelStats.postsAfterPrefilter = counts.postsAfterPrefilter;
      ledger.count((stats) => {
        stats.funnel.postsFetched += counts.postsFetched;
        stats.funnel.postsAfterPrefilter += counts.postsAfterPrefilter;
        stats.funnel.channelsFetched++;
      });
      saveChannel(node, { status: 'fetched', stats: channelStats });
    },
    readFailed(node, reason) {
      saveChannel(node, { status: 'failed', reason });
    },
    gatedOut(node, gate) {
      ledger.count((stats) => {
        stats.funnel.channelsGatedOut++;
      });
      saveChannel(node, { status: 'gated_out', score: gate.score, stats: gate.stats, reason: gate.reason });
    },
    expansionRefused(node, gate, reason) {
      saveChannel(node, { status: 'gated_out', score: gate.score, stats: gate.stats, reason });
    },
    expanded(node, gate) {
      ledger.count((stats) => {
        stats.funnel.channelsExpanded++;
      });
      saveChannel(node, { status: 'expanded', score: gate.score, stats: gate.stats });
    },
    judgedAtLastLevel(node, gate) {
      saveChannel(node, { status: 'fetched', score: gate.score, stats: gate.stats });
    },

    levelStarted(depth) {
      ledger.count((stats) => {
        stats.depthReached = Math.max(stats.depthReached, depth);
      });
    },
    survived(n) {
      ledger.count((stats) => {
        stats.funnel.postsAfterJev += n;
      });
    },

    criteriaAsked(estimate) {
      ledger.count((stats) => {
        if (!stats.walkTopic) throw new Error('This run has no walk topic of its own.');
        const { jevCalls, jevInputTokens, jevCostUsd } = stats.cost;
        stats.walkTopic.asked = { kept: stats.funnel.postsAfterJev, jevCalls, jevInputTokens, jevCostUsd };
        stats.funnel.postsAfterJev = 0;
        stats.estimate = estimate;
      });
      ledger.checkpoint();
    },
    criteriaKept(n) {
      ledger.count((stats) => {
        stats.funnel.postsAfterJev = n;
      });
    },
  };
}
