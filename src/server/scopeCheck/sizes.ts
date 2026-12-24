// How many posts of each group a scope check asks. Worked out once, before the first request, from
// the cost: a size is fixed before the start, because asking until the result looks clear would make
// the range wrong.

import { DEFAULT_SIZES } from '../../shared/scopeCheck.js';

/** A check costs at most this, and a third of it is kept for the second reader (#147). */
export const CHECK_LIMIT_USD = 0.03;
export const JEV_LIMIT_USD = (CHECK_LIMIT_USD * 2) / 3;

/** The selected posts are the last to fall below this. */
const SELECTED_AT_LEAST = 100;

/** The dollars for asking these many posts of the two groups, in the order of the draw; null without a price. */
export type CostOfSample = (selected: number, leftOut: number) => number | null;

export interface Sizes {
  selected: number;
  leftOut: number;
  /** Smaller than the default because of the cost. */
  smaller: boolean;
  costKnown: boolean;
}

/** The largest whole number from 0 to `most` that fits; 0 when none does. */
function largest(most: number, fits: (n: number) => boolean): number {
  let low = 0;
  let high = most;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(mid)) low = mid;
    else high = mid - 1;
  }
  return low;
}

export function sampleSizes(selectedPosts: number, leftOutPosts: number, costOf: CostOfSample): Sizes {
  const selected = Math.min(selectedPosts, DEFAULT_SIZES.selected);
  const leftOut = Math.min(leftOutPosts, DEFAULT_SIZES.leftOut + DEFAULT_SIZES.selected - selected);
  if (costOf(selected, leftOut) === null) return { selected, leftOut, smaller: false, costKnown: false };
  const fits = (a: number, b: number) => costOf(a, b)! <= JEV_LIMIT_USD;
  const known = (a: number, b: number, smaller: boolean): Sizes => ({ selected: a, leftOut: b, smaller, costKnown: true });
  if (fits(selected, leftOutPosts)) return known(selected, leftOutPosts, false);
  if (fits(selected, leftOut)) return known(selected, leftOut, false);

  // Both shrink by the same share, in steps of a thousandth.
  const STEPS = 1000;
  const floor = Math.min(selected, SELECTED_AT_LEAST);
  const at = (step: number): [number, number] => [Math.max(floor, Math.floor((selected * step) / STEPS)), Math.floor((leftOut * step) / STEPS)];
  if (fits(...at(0))) return known(...at(largest(STEPS, (step) => fits(...at(step)))), true);
  return known(largest(floor, (n) => fits(n, 0)), 0, true);
}
