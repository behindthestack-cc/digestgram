import { formatUsd } from '../../shared/format';
import type { ScopeEstimate } from '../../shared/scopeCheck';

/** What starting costs, in words. */
export function costWords(estimate: Pick<ScopeEstimate, 'costUsd'> | null): string {
  if (!estimate) return 'working out the cost…';
  if (estimate.costUsd === null) return 'cost unknown';
  const cost = formatUsd(estimate.costUsd);
  return /^\d|^\$/.test(cost) ? `about ${cost}` : cost;
}
