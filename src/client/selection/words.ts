// Amounts and times of asking Jev, in words.

import { formatNumber } from '../ui';

/** A cost. Null when the model's price isn't known, which is never the same as nothing. */
export function usdWords(usd: number | null): string {
  if (usd === null) return 'the price isn’t known';
  if (usd === 0) return 'nothing';
  return usd < 0.01 ? 'under 0.01 USD' : `${usd.toFixed(2)} USD`;
}

/** The same as the end of a sentence about what is about to start. */
export const expectedCost = (usd: number | null): string => (usd === null ? 'the price isn’t known' : `expected cost ${usdWords(usd)}`);

export const countWords = (n: number, one: string, many = `${one}s`): string => `${formatNumber(n)} ${n === 1 ? one : many}`;

export function timeWords(seconds: number): string {
  if (seconds < 90) return `about ${countWords(Math.max(1, seconds), 'second')}`;
  return `about ${countWords(Math.round(seconds / 60), 'minute')}`;
}
