import { describe, expect, it } from 'vitest';
import { estimateStages, surelyMatching, type SaidBand, type StageGroup } from '../src/server/scopeCheck/secondStage.js';
import { DEFAULT_LIMITS } from '../src/shared/scopeCheck.js';

/** What a person says of a left-out post, as the estimate takes it (#167). */

type Judged = NonNullable<StageGroup['bands'][number]['judged']>;

const group = (posts: number, answered: number[], read: number[], confirmed: number[], judged: (Judged | undefined)[] = []): StageGroup => ({
  posts,
  asked: answered.reduce((a, b) => a + b, 0),
  refused: 0,
  bands: answered.map((n, h) => ({ answered: n, read: read[h] ?? 0, confirmed: confirmed[h] ?? 0, ...(judged[h] ? { judged: judged[h] } : {}) })),
});

// A selection with many matching posts, and left-out posts with a few “yes” that may all be mistakes.
const SELECTED = group(400, [200, 30, 20, 30, 40, 40, 40], [10, 30, 20, 30, 40, 40, 20], [0, 6, 6, 15, 30, 35, 19]);
const LEFT = (judged: (Judged | undefined)[] = []) => group(3000, [950, 150, 60, 20, 10, 6, 4], [10, 30, 60, 20, 10, 6, 4], [0, 0, 3, 3, 3, 2, 1], judged);
const YES = [0, 0, 3, 3, 3, 2, 1];
const all = (no: (of: number) => number): (Judged | undefined)[] => YES.map((of) => (of ? { of, change: -no(of) || 0 } : undefined));

const run = (left: StageGroup) => estimateStages(SELECTED, left, DEFAULT_LIMITS, 2000);

describe('a person’s answers on left-out posts', () => {
  it('leave the numbers exactly as they are while there are none', () => {
    expect(run(LEFT(YES.map(() => ({ of: 0, change: 0 }))))).toEqual(run(LEFT()));
  });

  it('take the allowance for wrong “yes” away for what was judged: all “matters” raises the lower end of the left-out posts', () => {
    const none = run(LEFT());
    const judged = run(LEFT(all(() => 0)));
    expect(judged.leftOut.low).toBeGreaterThan(none.leftOut.low);
    // What the model may have missed, and chance, stay.
    expect(judged.leftOut.high).toBeGreaterThan(judged.leftOut.low);
  });

  it('keep the allowance for the posts nobody judged: half judged lies between none and all', () => {
    const half: (Judged | undefined)[] = YES.map((of) => (of ? { of: Math.ceil(of / 2), change: 0 } : undefined));
    const [none, some, every] = [run(LEFT()), run(LEFT(half)), run(LEFT(all(() => 0)))];
    expect(some.leftOut.low).toBeGreaterThanOrEqual(none.leftOut.low);
    expect(some.leftOut.low).toBeLessThanOrEqual(every.leftOut.low);
    expect(some.share!.high).toBeGreaterThanOrEqual(every.share!.high);
  });

  it('follow the person who says “doesn’t matter” of every one: fewer left out, and a higher share', () => {
    const none = run(LEFT());
    const judged = run(LEFT(all((of) => of)));
    expect(judged.leftOut.high).toBeLessThan(none.leftOut.high);
    expect(judged.share!.low).toBeGreaterThan(none.share!.low);
  });

  it('don’t touch the selected posts', () => {
    expect(run(LEFT(all(() => 0))).selected).toEqual(run(LEFT()).selected);
  });
});

describe('a “matters” of the search, and of the sample, among what surely matches', () => {
  const band = (read: number, confirmed: number, judged?: number): SaidBand[] => [0, 1, 2, 3, 4, 5, 6].map((h) => (h === 4 ? { read, confirmed, jevYes: 0, ...(judged === undefined ? {} : { judged }) } : { read: 0, confirmed: 0, jevYes: 0 }));

  it('counts in full: what a person says matters surely does', () => {
    expect(surelyMatching(band(5, 3, 0))).toBe(surelyMatching(band(5, 3)));
    // All three judged: no allowance is left, and the three are the person’s.
    expect(surelyMatching(band(5, 3, 3), 3)).toBe(3);
    expect(surelyMatching(band(5, 3, 3), 0)).toBe(0);
  });
});
