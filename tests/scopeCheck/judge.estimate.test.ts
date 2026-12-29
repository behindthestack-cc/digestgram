import { describe, expect, it } from 'vitest';
import type { KnownPosts } from '../../src/server/scopeCheck/estimate.js';
import type { Answer } from '../../src/server/scopeCheck/judged.js';
import { BANDS, estimateStages, randoms, surelyMatching, type SaidBand, type StageGroup } from '../../src/server/scopeCheck/secondStage.js';
import { DEFAULT_LIMITS } from '../../src/shared/scopeCheck.js';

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

describe('the allowance for a person’s slips', () => {
  /** A made check with answers, and what the estimate is given of them. */
  function table(seed: number) {
    const { uniform } = randoms(seed);
    const upTo = (n: number) => Math.floor(uniform() * (n + 1));
    const answers: Answer[] = [];
    const made = (posts: number, judge: number) => {
      const bands = BANDS.map((_, h) => {
        const answered = h === 0 ? 100 + upTo(400) : upTo(40);
        const read = Math.min(answered, h === 0 ? upTo(20) : upTo(20));
        const confirmed = upTo(Math.ceil(read / (h === 0 ? 8 : 1.5)));
        const of = Math.min(confirmed, upTo(Math.ceil(confirmed * judge)));
        const no = upTo(of);
        for (let i = 0; i < of; i++) answers.push({ matters: i >= no, band: h });
        return { answered, read, confirmed, ...(of ? { judged: { of, change: -no || 0 } } : {}) };
      });
      const asked = bands.reduce((n, b) => n + b.answered, 0);
      return { posts: asked + upTo(posts), asked, refused: 0, bands };
    };
    const selected = made(300, 0);
    const leftOut = made(3000, uniform() < 0.3 ? 0.3 : 1);
    // Posts of the search alone, answered too.
    for (let i = upTo(3); i > 0; i--) answers.push({ matters: uniform() < 0.5, band: null });
    const byHand = answers.filter((a) => a.matters).length;
    const matching = byHand + upTo(10);
    const known = { matching, surely: byHand + upTo(matching - byHand), ...(byHand ? { byHand } : {}), found: matching + 20, foundMatching: matching, foundOpen: 5, rest: { answered: 100, matching: upTo(5), refused: 0 } };
    return { selected, leftOut, known, answers };
  }

  /** A made check in which every “yes” of the left-out sample is dismissed, and the search knows of more posts than the sample allows for. */
  function dismissed(seed: number) {
    const { uniform } = randoms(seed);
    const upTo = (n: number) => Math.floor(uniform() * (n + 1));
    const no = [0, 0, 1 + upTo(1), upTo(2), upTo(1)];
    const answered = [500, 10, 10, 10, 10, 10, 10];
    const selected = group(560, answered, BANDS.map(() => 10), [0, 0, 1, upTo(3), upTo(4), upTo(4), upTo(8)]);
    const leftOut = group(560 + upTo(1500), answered, BANDS.map(() => 10), no, no.map((of) => (of ? { of, change: -of } : undefined)));
    const found = 20 + upTo(60);
    const known = { matching: found, surely: upTo(found), found, foundMatching: found, foundOpen: 0, rest: { answered: 560, matching: 0, refused: 0 } };
    return { selected, leftOut, known, answers: no.flatMap((n, h) => Array<Answer>(n).fill({ matters: false, band: h })) };
  }

  /** The same check with the allowance and without it. */
  function onlyWidens(seed: number, { selected, leftOut, known, answers }: { selected: StageGroup; leftOut: StageGroup; known?: KnownPosts; answers: Answer[] }) {
    const without = estimateStages(selected, leftOut, DEFAULT_LIMITS, 300, known);
    const allowed = estimateStages(selected, leftOut, DEFAULT_LIMITS, 300, known, { answers });
    const at = `seed ${seed}`;
    for (const of of ['selected', 'leftOut'] as const) {
      expect(allowed[of].low, at).toBeLessThanOrEqual(without[of].low);
      expect(allowed[of].high, at).toBeGreaterThanOrEqual(without[of].high);
    }
    expect(allowed.leftOut.missed, at).toBe(without.leftOut.missed);
    if (without.share) {
      expect(allowed.share!.low, at).toBeLessThanOrEqual(without.share.low + 1e-12);
      expect(allowed.share!.high, at).toBeGreaterThanOrEqual(without.share.high - 1e-12);
    }
    expect(allowed.results, at).toEqual(expect.arrayContaining(without.results));
    expect(estimateStages(selected, leftOut, DEFAULT_LIMITS, 300, known, { answers }), at).toEqual(allowed);
  }

  it('only widens: no lower end higher, no upper end lower, no result lost', () => {
    for (let seed = 1; seed <= 150; seed++) onlyWidens(seed, table(seed));
  }, 60_000);

  it('only widens where the search knows of more posts than the sample allows for', () => {
    for (let seed = 1; seed <= 60; seed++) onlyWidens(seed, dismissed(seed));
  }, 60_000);

  it('only widens where next to nothing matches: a collection that holds a post only by a slip says nothing of the share', () => {
    const selected = group(74, [69, 0, 0, 0, 0, 0, 0], [7], []);
    const leftOut = group(311, [180, 0, 6, 0, 0, 0, 0], [10, 0, 6], [0, 0, 4], [undefined, undefined, { of: 4, change: -4 }]);
    onlyWidens(1, { selected, leftOut, answers: Array<Answer>(4).fill({ matters: false, band: 2 }) });
  });

  it('keeps most of several “matters” certain, and not one beside twelve “doesn’t matter”', () => {
    const left = (yes: number, no: number) => {
      const answers = [...Array<boolean>(yes).fill(true), ...Array<boolean>(no).fill(false)].map((matters) => ({ matters, band: null }));
      const known = { matching: yes, surely: yes, byHand: yes, found: 20, foundMatching: yes, foundOpen: 0, rest: { answered: 900, matching: 0, refused: 0 } };
      const nothing = group(3000, [1000, 0, 0, 0, 0, 0, 0], [], []);
      return estimateStages(group(400, [200, 0, 0, 0, 0, 0, 0], [10], [0]), nothing, DEFAULT_LIMITS, 2000, known, { answers }).leftOut.low;
    };
    expect(left(6, 0)).toBeGreaterThanOrEqual(4);
    expect(left(1, 12)).toBe(0);
  });
});
