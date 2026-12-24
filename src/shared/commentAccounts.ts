// Whether few accounts wrote much of what is there (#123). A fact beside the numbers, and nothing
// about which accounts.

import { MIN_FOR_SHARE } from './commentNumbers.js';

export interface FewAccounts {
  /** How many comments each of the (at most three) most active accounts wrote, the most first. */
  top: number[];
  /** Those together. */
  wrote: number;
  /** The comments by commenters. */
  of: number;
}

/**
 * From the number of comments of each commenter. Said only from 20 comments on, and only when the
 * three most active accounts wrote more than a third of them.
 */
export function fewAccounts(counts: readonly number[]): FewAccounts | null {
  const of = counts.reduce((a, b) => a + b, 0);
  if (of < MIN_FOR_SHARE) return null;
  const top = [...counts].sort((a, b) => b - a).slice(0, 3);
  const wrote = top.reduce((a, b) => a + b, 0);
  return wrote * 3 > of ? { top, wrote, of } : null;
}
