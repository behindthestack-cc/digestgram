// What a check says of a person's answers on the left-out posts (#167), in words for a beginner.

import { formatNumber } from './format.js';
import type { ScopeCheckView, ScopeMeasurement } from './scopeCheck.js';

/** That the result holds the person's own answers, and of how many posts; null where there are none. */
export const judgedWords = ({ judged = 0 }: Pick<ScopeMeasurement, 'judged'>): string | null =>
  judged === 0 ? null : `${judged === 1 ? '1 left-out post was' : `${formatNumber(judged)} left-out posts were`} judged by hand; the numbers follow ${judged === 1 ? 'that answer' : 'those answers'}.`;

/** The same on the pages, to the person who answered. */
export const youWords = ({ judged = 0 }: Pick<ScopeMeasurement, 'judged'>): string | null =>
  judged === 0 ? null : `This result includes your own ${judged === 1 ? 'answer on 1 left-out post' : `answers on ${formatNumber(judged)} left-out posts`}.`;

/** The one sentence before the posts to judge; null where there are none. */
export function judgeWords({ toJudge = [], measurement }: Pick<ScopeCheckView, 'toJudge' | 'measurement'>): string | null {
  const n = toJudge.length;
  if (n === 0) return null;
  const one = n === 1;
  if (toJudge.every((p) => p.matters !== null)) return one ? 'You answered for this left-out post.' : `You answered for all ${formatNumber(n)} of these left-out posts.`;
  // More than one result left: the check can’t tell which.
  if (measurement.results.length > 1) {
    return one
      ? 'This left-out post looks as if it matters; say whether it does, and the check can tell more.'
      : `These ${formatNumber(n)} left-out posts look as if they matter; say for each, and the check can tell more.`;
  }
  return one
    ? 'A second model says this left-out post matches. Say whether it matters to you.'
    : `A second model says these ${formatNumber(n)} left-out posts match. Say for each whether it matters to you.`;
}
