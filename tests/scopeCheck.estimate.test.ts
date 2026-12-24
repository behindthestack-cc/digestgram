import { describe, expect, it } from 'vitest';
import { groupEstimate, possibleResults, shareRange, largerSample, measure, type GroupCounts } from '../src/server/scopeCheck/estimate.js';
import { DEFAULT_LIMITS } from '../src/shared/scopeCheck.js';

/** The estimate of a scope check (#145): pure numbers, no database and no model. */

const group = (posts: number, answered: number, matching: number): GroupCounts => ({ posts, asked: answered, answered, matching });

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

  it('is everything when nothing was answered', () => {
    expect(groupEstimate(40, 0, 0)).toEqual({ point: null, low: 0, high: 40 });
  });
});

describe('the share the selection has', () => {
  it('is taken from the corners of the two ranges', () => {
    const range = shareRange({ low: 40, high: 60 }, { low: 10, high: 20 });
    expect(range).toEqual({ low: 40 / 60, high: 60 / 70 });
  });

  it('is none when nothing at all matches', () => {
    expect(shareRange({ low: 0, high: 0 }, { low: 0, high: 0 })).toBeNull();
  });
});

describe('the results that the ranges allow', () => {
  const results = (a: [number, number], b: [number, number]) => possibleResults({ low: a[0], high: a[1] }, { low: b[0], high: b[1] }, DEFAULT_LIMITS);

  it.each([
    ['fits', [90, 100], [0, 10], ['fits']],
    ['may miss some', [60, 70], [30, 40], ['may_miss']],
    ['made for something else', [10, 20], [80, 90], ['other']],
    ['too little', [3, 5], [0, 8], ['too_little']],
  ] as const)('says %s when the whole range says so', (_, a, b, expected) => {
    expect(results([...a], [...b])).toEqual(expected);
  });

  it.each([
    ['a border between fits and may miss', [70, 90], [15, 25], ['fits', 'may_miss']],
    ['a border between may miss and other', [40, 60], [45, 55], ['may_miss', 'other']],
    ['a border of the 20', [10, 15], [0, 10], ['may_miss', 'too_little']],
  ] as const)('names every result across %s', (_, a, b, expected) => {
    expect(results([...a], [...b])).toEqual(expected);
  });

  it('counts exactly 80 percent as fits', () => {
    expect(results([80, 80], [20, 20])).toEqual(['fits']);
    expect(results([50, 50], [50, 50])).toEqual(['may_miss']);
  });

  it('never says fits while a pair inside the ranges says otherwise', () => {
    for (let low1 = 0; low1 < 40; low1 += 7)
      for (let high2 = 0; high2 < 60; high2 += 9) {
        const got = results([low1, low1 + 25], [0, high2]);
        const truth = new Set<string>();
        for (let m1 = low1; m1 <= low1 + 25; m1++)
          for (let m2 = 0; m2 <= high2; m2++) truth.add(m1 + m2 < 20 ? 'too_little' : m1 / (m1 + m2) >= 0.8 ? 'fits' : m1 / (m1 + m2) >= 0.5 ? 'may_miss' : 'other');
        expect(new Set(got)).toEqual(truth);
      }
  });
});

describe('a whole check', () => {
  it('is not measured when fewer than half of a sample got an answer', () => {
    const m = measure({ selected: { posts: 500, asked: 100, answered: 100, matching: 50 }, leftOut: { posts: 5000, asked: 300, answered: 149, matching: 1 } }, DEFAULT_LIMITS);
    expect(m.state).toBe('not_measured');
    expect(m.results).toEqual([]);
  });

  it('measures with what was answered, with a wider range', () => {
    const all = measure({ selected: group(500, 100, 50), leftOut: group(5000, 300, 0) }, DEFAULT_LIMITS);
    const some = measure({ selected: group(500, 100, 50), leftOut: { posts: 5000, asked: 300, answered: 150, matching: 0 } }, DEFAULT_LIMITS);
    expect(some.state).toBe('measured');
    expect(some.leftOut.high).toBeGreaterThan(all.leftOut.high);
  });

  it('measures a selection with no left-out posts', () => {
    const m = measure({ selected: group(300, 100, 60), leftOut: group(0, 0, 0) }, DEFAULT_LIMITS);
    expect(m.results).toEqual(['fits']);
  });
});

describe('the larger sample that is offered', () => {
  it('is none when the result is decided', () => {
    expect(largerSample({ selected: group(500, 500, 400), leftOut: group(5000, 5000, 10) }, DEFAULT_LIMITS)).toBeNull();
  });

  it('is large enough to decide, when the numbers stay as they are', () => {
    const counts = { selected: group(1000, 100, 90), leftOut: group(8000, 300, 6) };
    const offer = largerSample(counts, DEFAULT_LIMITS)!;
    expect(offer.leftOut).toBeGreaterThan(300);
    const x = Math.round((6 / 300) * offer.leftOut);
    const y = Math.round(0.9 * offer.selected);
    expect(measure({ selected: group(1000, offer.selected, y), leftOut: group(8000, offer.leftOut, x) }, DEFAULT_LIMITS).results).toHaveLength(1);
  });

  it('says when only asking all left-out posts would decide', () => {
    // 80 matching posts selected and about 20 left out is exactly the border.
    const offer = largerSample({ selected: group(80, 80, 80), leftOut: group(8000, 400, 1) }, DEFAULT_LIMITS)!;
    expect(offer).toEqual({ selected: 80, leftOut: 8000, all: true });
  });
});
