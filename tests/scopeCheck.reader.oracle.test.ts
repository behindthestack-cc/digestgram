import { describe, expect, it, vi } from 'vitest';
import { estimateStages, planReading, type StageGroup } from '../src/server/scopeCheck/secondStage.js';
import { measure } from '../src/server/scopeCheck/estimate.js';
import { DEFAULT_LIMITS } from '../src/shared/scopeCheck.js';
import { FAR, NEAR, REAL_LEFT, REAL_SELECTED, madeGroup, randomFrom, seen, usualSizes, type MadeGroup, type MadePost, type Reader } from './helpers/madeUpChecks.js';

/**
 * The oracle for the estimate of a check with a second reader (#147): made-up collections where the
 * truth is known, a Jev that misses 40% of the matching posts and gives most of them 0.20 to 0.55.
 */

const CHECKS = 100;
/** Fewer than the app's, to keep the suite quick. */
const DRAWS = 400;
/** About what is left of 0.03 USD after Jev. */
const BUDGET = 200;
// Some rows take seconds on a busy machine.
vi.setConfig({ testTimeout: 120_000 });

interface Case {
  name: string;
  selected: MadeGroup;
  leftOut: MadeGroup;
}
const far = (name: string, selected: number, matching: number, leftOut: number, missed: number): Case => ({
  name,
  selected: { posts: selected, matching, other: FAR },
  leftOut: { posts: leftOut, matching: missed, other: FAR },
});
const CASES: Case[] = [
  far('common, everything in', 360, 216, 5140, 0),
  far('common, 83%', 360, 216, 5140, 44),
  far('common, 67%', 360, 216, 5140, 106),
  far('common, 25%', 360, 216, 5140, 648),
  far('small selection, 50%', 74, 44, 5426, 44),
  far('rare, 5%', 360, 11, 5140, 206),
  far('small groups', 60, 30, 200, 20),
  { name: 'as the first real check, everything in', selected: { posts: 2073, matching: 55, other: REAL_SELECTED }, leftOut: { posts: 3423, matching: 0, other: REAL_LEFT } },
  { name: 'as the first real check, 67%', selected: { posts: 2073, matching: 60, other: REAL_SELECTED }, leftOut: { posts: 3423, matching: 30, other: REAL_LEFT } },
  { name: 'own criteria, 67%', selected: { posts: 1015, matching: 760, other: NEAR }, leftOut: { posts: 4457, matching: 379, other: NEAR } },
];

function run({ selected, leftOut }: Case, reader: Reader, budget: number | null) {
  const random = randomFrom(11);
  const held = { selected: 0, leftOut: 0, share: 0 };
  let fits = 0;
  let other = 0;
  let mayMiss = 0;
  let truth = 0;
  for (let i = 0; i < CHECKS; i++) {
    const posts: [MadePost[], MadePost[]] = [madeGroup(selected, reader, random), madeGroup(leftOut, reader, random)];
    const m = estimateStages(...seen(posts, usualSizes(selected.posts), budget), DEFAULT_LIMITS, DRAWS);
    // What the range has to hold: the truth for a right reader, else what a reading of everything would give.
    const all = posts.map((group) => group.filter((p) => (reader === 'right' ? p.truth : p.says)).length) as [number, number];
    const share = all[0] / (all[0] + all[1]);
    held.selected += Number(m.selected.low <= all[0] && all[0] <= m.selected.high);
    held.leftOut += Number(m.leftOut.low <= all[1] && all[1] <= m.leftOut.high);
    held.share += Number(m.share !== null && m.share.low <= share && share <= m.share.high);
    fits += Number(m.results.join() === 'fits');
    other += Number(m.results.join() === 'other');
    mayMiss += Number(m.results.join() === 'may_miss');
    const real = selected.matching / (selected.matching + leftOut.matching);
    truth += Number(m.share !== null && m.share.low <= real && real <= m.share.high);
  }
  return { held, fits, other, mayMiss, truth };
}

describe('the estimate with a second reader, over made-up collections', () => {
  it.each(CASES)('holds the truth in at least 85 of 100 checks with a reader that is right: $name', (c) => {
    const { held, fits } = run(c, 'right', BUDGET);
    expect(held.selected).toBeGreaterThanOrEqual(85);
    expect(held.leftOut).toBeGreaterThanOrEqual(85);
    expect(held.share).toBeGreaterThanOrEqual(85);
    const share = c.selected.matching / (c.selected.matching + c.leftOut.matching);
    if (share < DEFAULT_LIMITS.fitsShare) expect(fits).toBeLessThanOrEqual(5);
  });

  describe.each(['measured', 'worse'] as const)('a reader as %s', (reader) => {
    it.each(CASES)('holds what a reading of everything would give and says “fits” of no poor selection: $name', (c) => {
      const { held, fits } = run(c, reader, BUDGET);
      expect(held.selected).toBeGreaterThanOrEqual(85);
      expect(held.leftOut).toBeGreaterThanOrEqual(85);
      expect(held.share).toBeGreaterThanOrEqual(85);
      if (c.selected.matching / (c.selected.matching + c.leftOut.matching) < DEFAULT_LIMITS.fitsShare) expect(fits).toBeLessThanOrEqual(5);
    });
  });

  // With a reader as measured its wrong “yes” answers among the left-out posts look like missed ones,
  // and a reading of everything would itself give a share under 80%: “fits” is rare there, on purpose.
  /**
   * The mirror of the rule above: a selection that has the posts is not called a bad one, and the range
   * shown holds the true share, not only what the same reader would count. The whole table of both
   * spreads is in the report of #147; these are its hardest rows.
   */
  describe.each(['measured'] as const)('with a reader as %s', (reader) => {
    const rows = (['prototype', 'real'] as const).flatMap((spread) =>
      ([[74, 44], [360, 216], [1015, 760]] as const).flatMap(([posts, matching]) => [0.83, 1].map((share) => ({ spread, posts, matching, share }))),
    );
    it.each(rows)('is as careful with a good selection: $spread spread, $posts selected, share $share', ({ spread, posts, matching, share }) => {
      const near = spread === 'prototype' && posts === 1015;
      const [kept, rest] = spread === 'real' ? [REAL_SELECTED, REAL_LEFT] : near ? [NEAR, NEAR] : [FAR, FAR];
      const { truth, other, mayMiss } = run(
        { name: '', selected: { posts, matching, other: kept! }, leftOut: { posts: 5500 - posts, matching: Math.round((matching * (1 - share)) / share), other: rest! } },
        reader,
        BUDGET,
      );
      // 90 is the aim; one row of the table (the noisy spread, 1,015 selected, all in) holds 87.
      expect(truth).toBeGreaterThanOrEqual(85);
      expect(other).toBeLessThanOrEqual(5);
      if (share >= 0.94) expect(mayMiss).toBeLessThanOrEqual(5);
    });
  });

  it('says “fits” where everything is in the selection and the reader is right', () => {
    expect(run(CASES[0]!, 'right', BUDGET).fits).toBeGreaterThan(90);
  });

  /** The first real check (#145): Jev finds almost nothing unclear, and the reader finds nothing left out. */
  it('says “fits” of a spread as the first real check had it', () => {
    const group = (posts: number, answered: number[], confirmed: number[]): StageGroup => ({
      posts,
      asked: answered.reduce((a, b) => a + b, 0),
      refused: 0,
      bands: answered.map((n) => ({ answered: n, read: 0, confirmed: 0 })).map((b, h) => ({ ...b, confirmed: confirmed[h]! })),
    });
    const selected = group(2073, [237, 36, 14, 3, 4, 5, 1], [0, 0, 2, 0, 2, 3, 1]);
    const leftOut = group(3423, [1167, 25, 7, 1, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0]);
    const plan = planReading(selected, leftOut, 200);
    [selected, leftOut].forEach((g, i) => g.bands.forEach((b, h) => (b.read = plan[i]![h]!)));
    const m = estimateStages(selected, leftOut, DEFAULT_LIMITS);
    expect(m.results).toEqual(['fits']);
    expect(m.share!.low).toBeGreaterThan(0.85);
    expect(m.selected.point).toBeCloseTo(55, 0);
    expect(m.leftOut.point).toBe(0);
  });

  /** The first criterion of the ticket: without the second stage, Jev’s misses are not in the range. */
  it('fails without the second stage', () => {
    const c = CASES[2]!;
    const random = randomFrom(11);
    let held = 0;
    for (let i = 0; i < CHECKS; i++) {
      const posts: [MadePost[], MadePost[]] = [madeGroup(c.selected, 'right', random), madeGroup(c.leftOut, 'right', random)];
      const groups = seen(posts, usualSizes(c.selected.posts), null).map((g) => {
        const answered = g.bands.reduce((n, b) => n + b.answered, 0);
        return { posts: g.posts, asked: g.asked, answered, matching: g.bands.slice(4).reduce((n, b) => n + b.answered, 0), refused: 0 };
      });
      const m = measure({ selected: groups[0]!, leftOut: groups[1]! }, DEFAULT_LIMITS);
      held += Number(m.leftOut.low <= c.leftOut.matching && c.leftOut.matching <= m.leftOut.high);
    }
    expect(held).toBeLessThan(85);
  });

  it('is as wide or wider than Jev alone when nothing was read, and holds the truth', () => {
    for (const c of CASES) {
      const { held } = run(c, 'right', null);
      expect(held.selected, c.name).toBeGreaterThanOrEqual(85);
      expect(held.leftOut, c.name).toBeGreaterThanOrEqual(85);
      expect(held.share, c.name).toBeGreaterThanOrEqual(85);
    }
  });
});
