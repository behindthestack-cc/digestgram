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
}

/** The newest few: older ones were written with other models and settings. */
const LAST = 5;

/** `runs` are a project's, newest first; `choice` is `digest`, `nothing` or a prompt's id. */
export function followCost(runs: RunSummary[], choice: string, length: DigestLength = DEFAULT_LENGTH): FollowCost | null {
  if (choice === NOTHING) return null;
  const paid = runs
    // A run on the Claude subscription says nothing of a price in dollars.
    .filter((r) => r.status === 'done' && !r.stats.cost.subscriptionTokens)
    .map((r) => {
      if (choice !== DIGEST) return r.kind === 'question' && r.stats.promptId === choice ? r.stats.cost.totalUsd : 0;
      // Before the readers most posts were left unread: such a digest says nothing of what one costs now.
      if (!r.stats.reading) return 0;
      // One that went on from a stopped digest paid only for the rest.
      if (r.stats.continues) return 0;
      // A digest of another length costs something else.
      if ((r.stats.digestLength ?? DEFAULT_LENGTH) !== length) return 0;
      // A walk's chat cost is what its digest cost; its Jev cost is the selection's.
      if (r.kind === 'walk') return r.stats.thenRun ? 0 : r.stats.cost.chatCostUsd;
      return r.kind === 'digest' ? r.stats.cost.totalUsd : 0;
    })
    .filter((cost) => cost > 0)
    .slice(0, LAST);
  return paid.length === 0 ? null : { min: Math.min(...paid), max: Math.max(...paid), runs: paid.length };
}
