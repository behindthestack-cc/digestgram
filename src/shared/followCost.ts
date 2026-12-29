// What the thing that follows a run's selection has cost in the project's earlier runs. It is the only
// ground for saying beforehand what it may cost: without such a run nothing is said.

import { DIGEST, NOTHING } from './thenRun.js';
import type { RunSummary } from './types.js';
import { DEFAULT_LENGTH, type DigestLength } from './digestLength.js';

export interface FollowCost {
  min: number;
  max: number;
  /** How many earlier runs the range comes from. */
  runs: number;
  /** Of runs on the Claude subscription. */
  tokens?: { min: number; max: number };
}

/** The newest few: older ones were written with other models and settings. */
const LAST = 5;

/** The dollars of what followed the selection in this run, where it says something of what that costs now; else null. */
function followedUsd(r: RunSummary, choice: string, length: DigestLength): number | null {
  if (choice !== DIGEST) return r.kind === 'question' && r.stats.promptId === choice ? r.stats.cost.totalUsd : null;
  // Before the readers most posts were left unread: such a digest says nothing of what one costs now.
  if (!r.stats.reading) return null;
  // One that went on from a stopped digest paid only for the rest.
  if (r.stats.continues) return null;
  // A digest of another length costs something else.
  if ((r.stats.digestLength ?? DEFAULT_LENGTH) !== length) return null;
  // A walk's chat cost is what its digest cost; its Jev cost is the selection's.
  if (r.kind === 'walk') return r.stats.thenRun ? null : r.stats.cost.chatCostUsd;
  return r.kind === 'digest' ? r.stats.cost.totalUsd : null;
}

const span = (all: number[]) => ({ min: Math.min(...all), max: Math.max(...all) });

/**
 * `runs` are a project's, newest first; `choice` is `digest`, `nothing` or a prompt's id. Only runs of
 * the source that is asked now count: the other says nothing of what this one costs.
 */
export function followCost(runs: RunSummary[], choice: string, length: DigestLength = DEFAULT_LENGTH, subscription = false): FollowCost | null {
  if (choice === NOTHING) return null;
  const paid = runs
    .filter((r) => r.status === 'done' && Boolean(r.stats.cost.subscriptionTokens) === subscription)
    .flatMap((r) => {
      const usd = followedUsd(r, choice, length);
      const counts = usd !== null && (subscription || usd > 0);
      return counts ? [{ usd: usd!, tokens: r.stats.cost.subscriptionTokens ?? 0 }] : [];
    })
    .slice(0, LAST);
  if (paid.length === 0) return null;
  return { ...span(paid.map((p) => p.usd)), runs: paid.length, ...(subscription ? { tokens: span(paid.map((p) => p.tokens)) } : {}) };
}
