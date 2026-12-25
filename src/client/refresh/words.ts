import { formatUsd } from '../ui';

/** “at most $0.20”, and no “at most under $0.01”. */
export const atMost = (usd: number | null): string => {
  if (usd === null) return 'price unknown';
  return usd > 0 && usd < 0.01 ? 'under $0.01' : `at most ${formatUsd(usd)}`;
};

export const money = (usd: number | null): string => (usd === null ? 'unknown' : formatUsd(usd));

/** The two prices a step asks about, with as many digits as it takes to tell them apart. */
export const prices = (shown: number | null, now: number | null): [string, string] => {
  const [a, b] = [money(shown), money(now)];
  return a === b && shown !== null && now !== null ? [`$${shown.toPrecision(2)}`, `$${now.toPrecision(2)}`] : [a, b];
};
