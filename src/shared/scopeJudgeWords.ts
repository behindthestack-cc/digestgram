// What a check says of a person's answers on the left-out posts (#167), in words for a beginner.

import { formatNumber } from './format.js';
import { resultSentence } from './scopeCheckWords.js';
import type { ScopeCheckView, ScopeMeasurement } from './scopeCheck.js';

/** That the result holds the person's own answers, and of how many posts; null where there are none. */
export const judgedWords = ({ judged = 0 }: Pick<ScopeMeasurement, 'judged'>): string | null =>
  judged === 0 ? null : `${judged === 1 ? '1 left-out post was' : `${formatNumber(judged)} left-out posts were`} judged by hand; the numbers follow ${judged === 1 ? 'that answer' : 'those answers'}.`;

/** The same on the pages, to the person who answered. */
export const youWords = ({ judged = 0 }: Pick<ScopeMeasurement, 'judged'>): string | null =>
  judged === 0 ? null : `This result includes your own ${judged === 1 ? 'answer on 1 left-out post' : `answers on ${formatNumber(judged)} left-out posts`}.`;

/** Beside the posts after an answer, where the result itself can be far above: how far the person is, and what the check says now. */
export function answeredWords({ toJudge = [], measurement, about }: Pick<ScopeCheckView, 'toJudge' | 'measurement' | 'about'>): string {
  const answered = toJudge.filter((p) => p.matters !== null).length;
  return `${formatNumber(answered)} of ${formatNumber(toJudge.length)} answered. The result now: ${resultSentence(measurement, about)}`;
}

/** The one sentence before the posts to judge; null where there are none. */
export function judgeWords({ toJudge = [], measurement }: Pick<ScopeCheckView, 'toJudge' | 'measurement'>): string | null {
  const n = toJudge.length;
  if (n === 0) return null;
  const one = n === 1;
  const open = toJudge.filter((p) => p.matters === null).length;
  if (open === 0) return one ? 'You answered for this left-out post.' : `You answered for all ${formatNumber(n)} of these left-out posts.`;
  // More than one result left: the check can’t tell which.
  const undecided = measurement.results.length > 1;
  // Nothing is said of the posts themselves any more: the person has just said that some don’t matter.
  if (open < n) {
    const others = open === 1 ? 'Say it for the last one too' : `Say it for the other ${formatNumber(open)} too`;
    return `You answered for ${formatNumber(n - open)} of these ${formatNumber(n)} left-out posts.${undecided ? ` ${others}, and the check can tell more.` : ''}`;
  }
  if (undecided) {
    return one
      ? 'This left-out post looks as if it matters; say whether it does, and the check can tell more.'
      : `These ${formatNumber(n)} left-out posts look as if they matter; say for each, and the check can tell more.`;
  }
  return one
    ? 'A second model says this left-out post matches. Say whether it matters to you.'
    : `A second model says these ${formatNumber(n)} left-out posts match. Say for each whether it matters to you.`;
}

/** An answer that wasn't saved, and why. A `TypeError` is what a call gets when the server can't be reached. */
export const unsavedWords = (err: Error): string =>
  err instanceof TypeError ? 'The answer wasn’t saved, because the app doesn’t answer. Try it again.' : `The answer wasn’t saved: ${err.message}`;
