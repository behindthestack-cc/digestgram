import { describe, expect, it } from 'vitest';
import { drawOrder, type SampledGroup } from '../src/server/scopeCheck/draw.js';
import { largerSample, measure, probabilityOf, groupEstimate, shareRange } from '../src/server/scopeCheck/estimate.js';
import { DEFAULT_LIMITS } from '../src/shared/scopeCheck.js';

/**
 * The oracle for the estimate (#145): made-up groups with a known number of matching posts, drawn
 * with the real draw and estimated. The truth has to be inside the range in at least 85 of 100 draws.
 */

const DRAWS = 200;
const AT_LEAST = 0.85;
const posts = (n: number) => Array.from({ length: n }, (_, i) => ({ postId: i, channelTgId: String(1 + (i % 7)), msgId: i }));
/** The matching posts of a group of N with M of them: those with the lowest ids. */
const matchingIn = (order: { postId: number }[], M: number, n: number) => order.slice(0, n).filter((p) => p.postId < M).length;

const subjects = (N: number) => [...new Set([0, 1, Math.round(N * 0.02), Math.round(N * 0.3), Math.round(N * 0.8), N].filter((m) => m <= N))];
const drawsOf = (N: number, group: SampledGroup) => {
  const all = posts(N);
  return Array.from({ length: DRAWS }, (_, seed) => drawOrder(all, seed + 1, group));
};

describe('the estimate over made-up groups', () => {
  // 10,000 posts drawn 200 times are two million hashes, which takes a few seconds on a busy machine.
  it.each([1, 10, 100, 1000, 10_000])('holds the matching posts of a group of %i in at least 85 of 100 draws', (N) => {
    const groups: SampledGroup[] = N < 10_000 ? ['selected', 'left_out'] : ['left_out'];
    for (const group of groups) {
      const orders = drawsOf(N, group);
      const n = Math.min(N, group === 'selected' ? 300 : 1200);
      for (const M of subjects(N)) {
        const held = orders.filter((order) => {
          const { low, high } = groupEstimate(N, n, matchingIn(order, M, n));
          return low <= M && M <= high;
        }).length;
        expect(held / DRAWS, `${group} N=${N} M=${M}`).toBeGreaterThanOrEqual(AT_LEAST);
      }
    }
  }, 60_000);

  it('holds the share in at least 85 of 100 draws', () => {
    const selected = drawsOf(400, 'selected');
    const leftOut = drawsOf(2000, 'left_out');
    for (const [M1, M2] of [[200, 0], [200, 20], [100, 100], [40, 200], [5, 5], [380, 1500]] as const) {
      const held = selected.filter((order, i) => {
        const range = shareRange(groupEstimate(400, 100, matchingIn(order, M1, 100)), groupEstimate(2000, 300, matchingIn(leftOut[i]!, M2, 300)));
        const share = M1 / (M1 + M2);
        return range !== null && range.low <= share && share <= range.high;
      }).length;
      expect(held / DRAWS, `M1=${M1} M2=${M2}`).toBeGreaterThanOrEqual(AT_LEAST);
    }
  }, 60_000);

  /** Asking a larger sample whenever the app isn't sure is a way of stopping: it must not spoil the range. */
  it('still holds the truth after the larger sample that is offered was taken', () => {
    const selected = drawsOf(400, 'selected');
    const leftOut = drawsOf(3000, 'left_out');
    let offered = 0;
    let decided = 0;
    for (const [M1, M2] of [[100, 25], [100, 100], [30, 15], [200, 5], [120, 20], [200, 80], [150, 105]] as const) {
      let second = 0;
      const held = selected.filter((order, i) => {
        const counts = (n1: number, n2: number) => ({
          selected: { posts: 400, asked: n1, answered: n1, matching: matchingIn(order, M1, n1), refused: 0 },
          leftOut: { posts: 3000, asked: n2, answered: n2, matching: matchingIn(leftOut[i]!, M2, n2), refused: 0 },
        });
        let now = counts(100, 300);
        const offer = largerSample(now, DEFAULT_LIMITS);
        if (offer) {
          second++;
          now = counts(offer.selected, offer.leftOut);
        }
        const m = measure(now, DEFAULT_LIMITS);
        const share = M1 / (M1 + M2);
        // A truth exactly on a border can't be promised to be told.
        if (offer && share !== DEFAULT_LIMITS.fitsShare && share !== DEFAULT_LIMITS.mayMissShare) {
          offered++;
          if (m.results.length === 1) decided++;
        }
        return (
          m.selected.low <= M1 && M1 <= m.selected.high && m.leftOut.low <= M2 && M2 <= m.leftOut.high && m.share!.low <= share && share <= m.share!.high
        );
      }).length;
      expect(second, `M1=${M1} M2=${M2} was never unsure`).toBeGreaterThan(0);
      expect(held / DRAWS, `M1=${M1} M2=${M2}`).toBeGreaterThanOrEqual(AT_LEAST);
    }
    // The page says that it would probably decide.
    expect(decided / offered).toBeGreaterThan(0.8);
  }, 60_000);
});

/** Better than drawing: the exact probability of coverage, which can't be lucky. */
describe('the exact coverage of the range', () => {
  const coverage = (N: number, M: number, n: number, rangeOf: (x: number) => { low: number; high: number }) => {
    let held = 0;
    for (let x = Math.max(0, n - (N - M)); x <= Math.min(n, M); x++) {
      const { low, high } = rangeOf(x);
      if (low <= M && M <= high) held += probabilityOf(N, M, n, x);
    }
    return held;
  };

  it.each([
    [1, 1],
    [10, 3],
    [50, 20],
    [500, 100],
    [5500, 300],
    [5500, 1200],
    [10_000, 1200],
  ])('is at least 90 percent for every subject of %i posts with %i asked', (N, n) => {
    const step = Math.max(1, Math.floor(N / 40));
    const table = [...new Set([0, 1, 2, 5, N - 1, N, ...Array.from({ length: 41 }, (_, i) => i * step)])].filter((M) => M >= 0 && M <= N);
    // The range is a function of x, so it is worked out once for each.
    const ranges = new Map<number, { low: number; high: number }>();
    const rangeOf = (x: number) => ranges.get(x) ?? ranges.set(x, groupEstimate(N, n, x)).get(x)!;
    for (const M of table) expect(coverage(N, M, n, rangeOf), `M=${M}`).toBeGreaterThanOrEqual(0.9 - 1e-9);
  });
});
