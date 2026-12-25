// What a check says of a person's answers on the left-out posts (#167), in words for a beginner.

import { formatNumber } from './format.js';
import type { ScopeMeasurement } from './scopeCheck.js';

/** That the result holds the person's own answers, and of how many posts; null where there are none. */
export const judgedWords = ({ judged = 0 }: Pick<ScopeMeasurement, 'judged'>): string | null =>
  judged === 0 ? null : `${judged === 1 ? '1 left-out post was' : `${formatNumber(judged)} left-out posts were`} judged by hand; the numbers follow ${judged === 1 ? 'that answer' : 'those answers'}.`;
