import { describe, expect, it } from 'vitest';
import { groupEstimate } from '../../src/server/scopeCheck/estimate.js';

/** The estimate of a scope check (#145): pure numbers, no database and no model. */

describe('the range of one group', () => {
  it('is a point when every post was answered', () => {
    expect(groupEstimate(7, 7, 3)).toEqual({ point: 3, low: 3, high: 3 });
    expect(groupEstimate(0, 0, 0)).toEqual({ point: 0, low: 0, high: 0 });
  });

  it('can still hold 53 matching posts when none of 300 of 5,500 matched', () => {
    expect(groupEstimate(5500, 300, 0)).toEqual({ point: 0, low: 0, high: 53 });
  });

  it('holds up to 12 after none of 1,200 of 5,500, and 5 to 32 after three', () => {
    expect(groupEstimate(5500, 1200, 0)).toMatchObject({ low: 0, high: 12 });
    expect(groupEstimate(5500, 1200, 3)).toMatchObject({ low: 5, high: 32 });
  });

  it('knows that the group is finite', () => {
    // Of 2 posts one was asked and matched: the other may match or not.
    expect(groupEstimate(2, 1, 1)).toEqual({ point: 2, low: 1, high: 2 });
  });

  /** The rule itself in whole numbers, without rounding: a tail of exactly 5% is out. */
  it('is exactly what the rule keeps, for every small group', () => {
    const rows: bigint[][] = [[1n]];
    for (let i = 1; i <= 26; i++) rows.push(Array.from({ length: i + 1 }, (_, j) => (rows[i - 1]![j - 1] ?? 0n) + (rows[i - 1]![j] ?? 0n)));
    const choose = (n: number, k: number) => rows[n]![k] ?? 0n;
    const kept = (N: number, n: number, x: number, M: number) => {
      const ways = (from: number, to: number) => {
        let sum = 0n;
        for (let k = from; k <= to; k++) sum += choose(M, k) * choose(N - M, n - k);
        return sum;
      };
      return ways(0, x) * 20n > choose(N, n) && ways(x, n) * 20n > choose(N, n);
    };
    for (let N = 1; N <= 26; N++)
      for (let n = 1; n <= N; n++)
        for (let x = 0; x <= n; x++) {
          const all = Array.from({ length: N + 1 }, (_, M) => M).filter((M) => kept(N, n, x, M));
          expect(groupEstimate(N, n, x), `${x} of ${n} of ${N}`).toMatchObject({ low: all[0], high: all.at(-1) });
        }
  });

  it('allows that the posts Jev refused all match, or none: a refusal is no accident', () => {
    expect(groupEstimate(100, 95, 0, 5)).toMatchObject({ point: 0, low: 0, high: 5 });
    expect(groupEstimate(100, 90, 40, 10)).toMatchObject({ low: 40, high: 50 });
    // None refused: the range is the plain one.
    expect(groupEstimate(5500, 1200, 3, 0)).toEqual(groupEstimate(5500, 1200, 3));
  });

  it('is everything when nothing was answered', () => {
    expect(groupEstimate(40, 0, 0)).toEqual({ point: null, low: 0, high: 40 });
  });
});
