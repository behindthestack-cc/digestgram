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

  it('that say “doesn’t matter” of one band’s “yes” don’t lower the share', () => {
    // A small selection, and many left-out posts that Jev all but denied, one of them with a “yes”.
    const few = group(60, [30, 10, 6, 4, 3, 3, 4], [10, 10, 6, 4, 3, 3, 4], [0, 1, 2, 2, 2, 2, 3]);
    const left = (judged: (Judged | undefined)[] = []) => group(3000, [950, 150, 60, 20, 10, 6, 4], [10, 30, 60, 20, 10, 6, 4], [0, 1, 8, 6, 5, 4, 3], judged);
    const share = (l: StageGroup, shareFrom?: number) => estimateStages(few, l, DEFAULT_LIMITS, 2000, undefined, { shareFrom }).share!;
    const before = share(left());
    // The lower end is held where it stands without the post, as view.ts does.
    const after = share(left([undefined, { of: 1, change: -1 }]), before.low);
    expect(after.high).toBeGreaterThanOrEqual(before.high);
    expect(after.low).toBeGreaterThanOrEqual(before.low);
  });

  it('don’t make it fit alone where the selected “yes” may be the model’s mistakes: those nobody judged', () => {
    // As many “yes” as mistakes alone could give, among the selected and the left-out posts.
    const doubtful = group(2000, [120, 75, 50, 30, 15, 6, 4], [10, 30, 50, 30, 15, 6, 4], [0, 2, 5, 6, 4, 3, 3]);
    const yes = [0, 1, 4, 5, 5, 3, 2];
    const left = group(3500, [480, 300, 200, 120, 60, 24, 16], [10, 30, 60, 60, 40, 24, 16], yes, yes.map((of) => (of ? { of, change: -of } : undefined)));
    expect(estimateStages(doubtful, left, DEFAULT_LIMITS, 2000).results).toContain('may_miss');
  });

  it('that say “matters” of posts the search found leave the share no higher than they give room for', () => {
    const known = (matching: number, byHand?: number) => ({ matching, surely: byHand ?? 0, ...(byHand === undefined ? {} : { byHand }), found: 60, foundMatching: matching, foundOpen: 0, rest: { answered: 1140, matching: 12, refused: 0 } });
    const few = group(60, [30, 10, 6, 4, 3, 3, 4], [10, 10, 6, 4, 3, 3, 4], [0, 1, 2, 2, 2, 2, 3]);
    const of = (k: ReturnType<typeof known>) => estimateStages(few, LEFT(), DEFAULT_LIMITS, 2000, k);
    const models = of(known(40));
    const person = of(known(40, 40));
    // The models can be wrong about each of the 40, a person’s word is certain.
    expect(models.results).toContain('fits');
    expect(person.results).not.toContain('fits');
    expect(person.results).not.toContain('too_little');
    expect(person.share!.high).toBeLessThanOrEqual(person.selected.high / (person.selected.high + 40));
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
