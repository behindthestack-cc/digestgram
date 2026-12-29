import { formatNumber, formatUsd } from '../../shared/format';
import { madeAgain, type ScopeCheckView, type ScopeEstimate } from '../../shared/scopeCheck';
import { withExpected } from '../../shared/subscription';
import { countWords } from '../../shared/words';

/** What starting costs, in words. */
export function costWords(estimate: (Pick<ScopeEstimate, 'costUsd' | 'tokens'> & { readsUpTo?: number }) | null): string {
  if (!estimate) return 'working out the cost…';
  if (estimate.costUsd === null) return withExpected('cost unknown', estimate);
  const cost = formatUsd(estimate.costUsd);
  // With a reading after Jev the figure is the most it takes: it reads no more than that pays for.
  const dollars = /^\d|^\$/.test(cost) ? `${estimate.readsUpTo ? 'at most' : 'about'} ${cost}` : cost;
  return withExpected(estimate.costUsd === 0 && estimate.tokens ? null : dollars, estimate);
}

/** The same for a check with other search words, which can find nothing that wasn’t asked before. */
export const newWordsCost = (estimate: Parameters<typeof costWords>[0] & object): string => (estimate.costUsd === 0 && !estimate.tokens ? 'nothing new to pay for' : costWords(estimate));

/** Whether a check that ended is worth starting anew: it has no result, or the second model couldn’t read it all. */
export const wantsAgain = ({ status, measurement, reading }: ScopeCheckView): boolean =>
  status !== 'running' && (status !== 'done' || measurement.state === 'not_measured' || madeAgain(reading));

/** Where a running check is: Jev first, then the second model. */
export function runningWords({ answered, asked }: Pick<ScopeCheckView, 'answered' | 'asked'>): string {
  return asked > 0 && answered >= asked
    ? 'Jev has answered; a second model is reading the unclear posts.'
    : `Asking Jev: ${formatNumber(answered)} of ${countWords(asked, 'post')} answered so far.`;
}
