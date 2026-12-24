import { describe, expect, it } from 'vitest';
import { blocksOf, capOf, requestsFor } from '../src/server/comments/plan.js';

/** The planner of the requests for one post (#120): from its number, the way and the limits. */

const limits = (over: Partial<{ perPost: number; share: number | null; remaining: number }> = {}) => ({ perPost: 100, share: null, remaining: 5000, ...over });
/** The blocks by their rank from the newest comment, as [start, size]. */
const ranks = (count: number, want: number) => blocksOf(count, want).map((b) => [count - b.hi, b.hi - b.lo]);

describe('how many comments of a post', () => {
  it('is the smallest of the limit per post, the share rounded up and what is left of the whole fetch', () => {
    expect(capOf(4312, limits({ share: 10 }))).toBe(100);
    expect(capOf(50, limits({ share: 10 }))).toBe(5);
    expect(capOf(51, limits({ share: 10 }))).toBe(6);
    expect(capOf(3, limits({ share: 1 }))).toBe(1);
    expect(capOf(4312, limits({ share: 10, remaining: 7 }))).toBe(7);
  });
});

describe('the blocks of the spread', () => {
  it('are five of a fifth each, the first at the newest comment and the last at the oldest', () => {
    expect(ranks(101, 100)).toEqual([[0, 20], [20, 20], [41, 20], [61, 20], [81, 20]]);
    expect(ranks(1000, 100)).toEqual([[0, 20], [245, 20], [490, 20], [735, 20], [980, 20]]);
    expect(ranks(10_000, 100)).toEqual([[0, 20], [2495, 20], [4990, 20], [7485, 20], [9980, 20]]);
  });

  it('hold at most 50 each, so above 250 there are more of them', () => {
    expect(ranks(10_000, 250).map(([, size]) => size)).toEqual([50, 50, 50, 50, 50]);
    expect(ranks(10_000, 300).map(([, size]) => size)).toEqual([50, 50, 50, 50, 50, 50]);
    expect(ranks(10_000, 300)[5]).toEqual([9950, 50]);
  });

  it('are smaller for a smaller number and never overlap', () => {
    expect(ranks(1000, 3)).toEqual([[0, 1], [500, 1], [999, 1]]);
    for (const want of [1, 4, 5, 7, 99, 251, 999]) {
      const all = ranks(1000, want);
      expect(all.reduce((sum, [, size]) => sum + size!, 0)).toBe(want);
      all.slice(1).forEach(([start], i) => expect(start).toBeGreaterThanOrEqual(all[i]![0]! + all[i]![1]!));
    }
  });
});

describe('the requests of a post', () => {
  const SIZES = [0, 1, 19, 20, 99, 100, 101, 1000, 10_000];

  it.each([
    ['newest', [0, 1, 1, 1, 1, 1, 1, 1, 1]],
    ['spread', [0, 1, 1, 1, 1, 1, 5, 5, 5]],
    ['most', [0, 1, 1, 1, 1, 1, 2, 10, 10]],
  ] as const)('for %s are as many as expected for each size of a thread', (way, expected) => {
    expect(SIZES.map((n) => requestsFor(way, n, limits()).length)).toEqual(expected);
  });

  it('jump between the blocks of the spread and ask the last one for 100, which proves where it is', () => {
    expect(requestsFor('spread', 1000, limits())).toEqual([
      { addOffset: 0, limit: 20 },
      { addOffset: 225, limit: 20 },
      { addOffset: 225, limit: 20 },
      { addOffset: 225, limit: 20 },
      { addOffset: 225, limit: 100 },
    ]);
  });

  it('begin at the oldest 1,000 for the most reactions, and read on from there', () => {
    const requests = requestsFor('most', 4312, limits());
    expect(requests[0]).toEqual({ addOffset: 3312, limit: 100 });
    expect(requests.slice(1)).toEqual(Array.from({ length: 9 }, () => ({ addOffset: 0, limit: 100 })));
  });

  it('are whole pages when everything is wanted', () => {
    expect(requestsFor('spread', 150, limits({ perPost: 200 }))).toEqual([{ addOffset: 0, limit: 100 }, { addOffset: 0, limit: 100 }]);
    expect(requestsFor('newest', 1000, limits({ perPost: 1000 }))).toHaveLength(10);
  });
});
