import { describe, expect, it } from 'vitest';
import { sampleSizes } from '../../src/server/scopeCheck/sizes.js';

/** How many posts a check asks, worked out before the first request (#145). */

const each = (dollars: number) => (selected: number, leftOut: number) => (selected + leftOut) * dollars;
const unknown = () => null;

describe('the size of the samples', () => {
  it('is 300 selected and 1,200 left out, and what the selected ones do not use goes to the left-out ones', () => {
    expect(sampleSizes(1000, 8000, unknown)).toEqual({ selected: 300, leftOut: 1200, smaller: false, costKnown: false });
    expect(sampleSizes(74, 8000, unknown)).toEqual({ selected: 74, leftOut: 1426, smaller: false, costKnown: false });
  });

  it('is all left-out posts where they fit into the limit', () => {
    expect(sampleSizes(360, 5000, each(0.000001))).toMatchObject({ selected: 300, leftOut: 5000, smaller: false });
  });

  it('shrinks both when it would cost more, the selected ones last below 100', () => {
    // 0.02 USD buys 800 posts.
    const got = sampleSizes(1000, 8000, each(0.000025));
    expect(got.smaller).toBe(true);
    expect(got.selected).toBeGreaterThanOrEqual(100);
    expect(got.selected).toBeLessThan(300);
    expect((got.selected + got.leftOut) * 0.000025).toBeLessThanOrEqual(0.02);
    expect((got.selected + got.leftOut) * 0.000025).toBeGreaterThan(0.0199);
    const dear = sampleSizes(1000, 8000, each(0.0004));
    expect(dear).toMatchObject({ selected: 50, leftOut: 0, smaller: true });
  });

  it('takes a project’s own sizes, which shrink to the limit in the same way', () => {
    const own = { selected: 1000, leftOut: 4000 };
    expect(sampleSizes(5000, 8000, each(0.000001), 0.02, own)).toMatchObject({ ...own, smaller: false });
    expect(sampleSizes(5000, 8000, unknown, 0.02, { selected: 1000 })).toMatchObject({ selected: 1000, leftOut: 1200 });
    const got = sampleSizes(5000, 8000, each(0.000025), 0.02, own);
    expect(got.smaller).toBe(true);
    expect((got.selected + got.leftOut) * 0.000025).toBeLessThanOrEqual(0.02);
    expect(got.leftOut / got.selected).toBeCloseTo(4, 1);
  });
});
