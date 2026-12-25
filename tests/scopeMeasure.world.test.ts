import { describe, expect, it } from 'vitest';
import { blindBand, blindDraw, couldMatch, fullAnswers, lowDraw, moreUnder, resultOf, toRead, truthOf, variant } from '../scripts/scopeMeasure/world.js';
import { DEFAULT_LIMITS } from '../src/shared/scopeCheck.js';

const ids = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);
/** 100 posts under 0.05, 100 from 0.05, 50 unclear, 40 from 0.5 and 10 from 0.8. */
const probabilities = new Map<number, number>(
  [...ids(0, 100).map((i) => [i, 0.01]), ...ids(100, 100).map((i) => [i, 0.1]), ...ids(200, 50).map((i) => [i, 0.2]), ...ids(250, 40).map((i) => [i, 0.6]), ...ids(290, 10).map((i) => [i, 0.9])] as [number, number][],
);

describe('what the second model is asked', () => {
  it('reads every post from 0.05 up that nobody read, a random draw under it and the blind ones, never one twice', () => {
    const read = new Set([200, 250, 0]);
    const { ids: asked, random } = toRead(probabilities, read, [1, 250, 0], 68, 60);
    expect(ids(100, 200).filter((i) => !read.has(i)).every((i) => asked.includes(i))).toBe(true);
    const under = asked.filter((i) => i < 100);
    // 60 drawn, and the blind post under 0.05 that wasn’t among them.
    expect(under.length).toBeGreaterThanOrEqual(60);
    expect(under.length).toBeLessThanOrEqual(61);
    expect(under).toContain(1);
    expect(asked).not.toContain(0);
    expect(asked).not.toContain(250);
    expect(new Set(asked).size).toBe(asked.length);
    // What the share under 0.05 is taken from: the draw and the blind posts, one read earlier too.
    expect([...random].sort((a, b) => a - b)).toEqual([...new Set([...under, 0])].sort((a, b) => a - b));
    expect(toRead(probabilities, read, [1, 250, 0], 68, 60)).toEqual({ ids: asked, random });
  });

  it('draws further posts under 0.05 that nobody read', () => {
    const first = toRead(probabilities, new Set(), [], 68, 40).random;
    const more = moreUnder(probabilities, new Set(first), 68, 40);
    expect(more).toHaveLength(40);
    expect(more.every((i) => i < 100 && !first.includes(i))).toBe(true);
  });
});

describe('the blind draw', () => {
  it('takes 15 of each of four bands, all of a band that has fewer, mixed in order', () => {
    const few = new Map([...probabilities].filter(([i]) => i < 250 || i >= 295));
    const draw = blindDraw(few, 68);
    expect(draw).toHaveLength(15 + 15 + 15 + 5);
    const inBand = (band: string) => draw.filter((i) => blindBand(few.get(i)!) === band).length;
    expect(['0.5 and up', '0.15 to 0.5', '0.05 to 0.15', 'under 0.05'].map(inBand)).toEqual([5, 15, 15, 15]);
    const bands = draw.map((i) => few.get(i)!);
    expect(bands).not.toEqual([...bands].sort());
    expect(bands).not.toEqual([...bands].sort().reverse());
  });
});

describe('the truth', () => {
  const verdicts = new Map<number, boolean>([...ids(200, 100).map((i) => [i, i % 2 === 0] as [number, boolean]), ...ids(100, 20).map((i) => [i, i < 104] as [number, boolean]), ...ids(0, 10).map((i) => [i, false] as [number, boolean])]);

  it('is what the second model says, and for a post nobody read under 0.05 none or the share of its group’s random draw', () => {
    // Under 0.05: ids 0 to 49 are one group. 0 to 9 and 50 to 59 are drawn at random, one of the first said yes.
    const low = new Map<number, boolean>([...ids(0, 20), ...ids(50, 10)].map((i) => [i, i === 0 || (i >= 10 && i < 20)]));
    const all = new Map([...verdicts, ...low]);
    const random = new Set([...ids(0, 10), ...ids(50, 10)]);
    const group = (id: number) => (id < 50 ? 'a' : 'b');
    const none = fullAnswers(probabilities, all, 1, 'none', random, group);
    expect(none.get(200)).toBe(true);
    expect(none.get(201)).toBe(false);
    expect([...ids(20, 30), ...ids(60, 40)].some((i) => none.get(i))).toBe(false);
    const drawn = fullAnswers(probabilities, all, 1, 'drawn', random, group);
    // 1 of the 10 of the first group said yes: about 3 of its other 30. The 10 others, all yes, don’t count; none in the second group.
    const found = ids(20, 30).filter((i) => drawn.get(i)).length;
    expect(found).toBeGreaterThan(0);
    expect(found).toBeLessThan(10);
    expect(ids(60, 40).some((i) => drawn.get(i))).toBe(false);
    expect(fullAnswers(probabilities, all, 1, 'drawn', random, group)).toEqual(drawn);
    // What only the judge found the model never says, however the world falls.
    const byHand = fullAnswers(probabilities, all, 1, 'drawn', random, group, new Set([0, ...ids(20, 30)]));
    expect(ids(0, 50).filter((i) => byHand.get(i))).toEqual([0, ...ids(10, 10)]);
    expect(lowDraw(probabilities, all, random, group)).toEqual([
      { group: 'a', posts: 50, drawn: 10, yes: 1, unread: 30 },
      { group: 'b', posts: 50, drawn: 10, yes: 0, unread: 40 },
    ]);
  });

  it('says how many unread posts of a group could still match, at 95 %', () => {
    // None of 75 leaves room for up to 4 in 100, one of 75 for 6; where nobody drew all may match.
    expect(couldMatch({ group: 'a', posts: 1075, drawn: 75, yes: 0, unread: 1000 })).toBe(40);
    expect(couldMatch({ group: 'a', posts: 1075, drawn: 75, yes: 1, unread: 1000 })).toBe(63);
    expect(couldMatch({ group: 'b', posts: 10, drawn: 0, yes: 0, unread: 10 })).toBe(10);
  });

  it('counts the matching posts of each group, the share and the result', () => {
    const matching = new Map(ids(0, 300).map((i) => [i, i < 50]));
    const truth = truthOf(new Set(ids(0, 45)), [...matching.keys()], matching, DEFAULT_LIMITS);
    expect(truth).toEqual({ selected: 45, leftOut: 5, share: 0.9, result: 'fits' });
    expect(resultOf(3, 4, DEFAULT_LIMITS)).toBe('too_little');
    expect(resultOf(60, 40, DEFAULT_LIMITS)).toBe('may_miss');
    expect(resultOf(20, 80, DEFAULT_LIMITS)).toBe('other');
  });
});

describe('a selection with another share, made from the stored answers', () => {
  const all = ids(0, 1000);
  const matching = new Map(all.map((i) => [i, i < 100]));
  const kept = new Set([...ids(0, 90), ...ids(500, 100)]);
  const p = new Map(all.map((i) => [i, i < 100 ? (i % 2 ? 0.9 : 0.2) : 0.01]));
  const shareOf = (v: { kept: Set<number>; posts: number[] }) => truthOf(v.kept, v.posts, matching, DEFAULT_LIMITS);

  it('moves matching posts from one group to the other and keeps the total', () => {
    const v = variant({ posts: all, kept, matching, probabilities: p }, 0.5, 1, 'move')!;
    expect(shareOf(v)).toMatchObject({ selected: 50, leftOut: 50 });
    expect(v.posts).toHaveLength(1000);
    expect(shareOf(variant({ posts: all, kept, matching, probabilities: p }, 0.95, 1, 'move')!)).toMatchObject({ selected: 95, leftOut: 5 });
  });

  it('is never under the share aimed at, whatever the number of matching posts', () => {
    for (const total of [33, 57, 61]) {
      const few = new Map(all.map((i) => [i, i < total]));
      for (const target of [0.25, 0.5, 0.7, 0.8, 0.9, 0.95]) {
        for (const way of ['move', 'leave'] as const) {
          const v = variant({ posts: all, kept: new Set(ids(0, 30)), matching: few, probabilities: p }, target, 1, way);
          if (v) expect(truthOf(v.kept, v.posts, few, DEFAULT_LIMITS).share).toBeGreaterThanOrEqual(target);
        }
      }
    }
  });

  it('moves at random, another set for each seed, or likelier the less sure ones', () => {
    const at = (seed: number, way: 'move' | 'move_low') => variant({ posts: all, kept, matching, probabilities: p }, 0.5, seed, way)!.kept;
    expect(at(1, 'move')).not.toEqual(at(2, 'move'));
    expect(at(1, 'move')).toEqual(at(1, 'move'));
    const movedLow = (seed: number, way: 'move' | 'move_low') => ids(0, 90).filter((i) => !at(seed, way).has(i) && p.get(i)! < 0.5).length;
    const sum = (way: 'move' | 'move_low') => [1, 2, 3, 4, 5].reduce((n, s) => n + movedLow(s, way), 0);
    expect(sum('move_low')).toBeGreaterThan(sum('move') + 20);
  });

  it('leaves matching posts out, and says when fewer than 30 would be left', () => {
    const v = variant({ posts: all, kept, matching, probabilities: p }, 0.75, 1, 'leave')!;
    expect(shareOf(v)).toMatchObject({ selected: 30, leftOut: 10 });
    expect(shareOf(v).share).toBeCloseTo(0.75);
    expect(v.posts).toHaveLength(940);
    expect(variant({ posts: all, kept, matching, probabilities: p }, 0.25, 1, 'leave')).toBeNull();
    expect(variant({ posts: ids(0, 20), kept, matching, probabilities: p }, 0.5, 1, 'move')).toBeNull();
  });
});
