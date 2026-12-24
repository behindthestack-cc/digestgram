// Amounts and times of asking Jev, in words.

/** A cost. Null when the model's price isn't known, which is never the same as nothing. */
export function usdWords(usd: number | null): string {
  if (usd === null) return 'the price isn’t known';
  if (usd === 0) return 'nothing';
  return usd < 0.01 ? 'under 0.01 USD' : `${usd.toFixed(2)} USD`;
}

export const countWords = (n: number, one: string): string => `${n.toLocaleString()} ${n === 1 ? one : `${one}s`}`;

export function timeWords(seconds: number): string {
  if (seconds < 90) return `about ${countWords(Math.max(1, seconds), 'second')}`;
  return `about ${countWords(Math.round(seconds / 60), 'minute')}`;
}
