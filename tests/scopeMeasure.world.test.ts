import { describe, expect, it } from 'vitest';
import { bandsOfDraw, blindDraw, fullAnswers, resultOf, toRead, truthOf, variant } from '../scripts/scopeMeasure/world.js';
import { DEFAULT_LIMITS } from '../src/shared/scopeCheck.js';

const ids = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);
/** 100 posts under 0.05, 100 from 0.05, 50 unclear, 40 from 0.5 and 10 from 0.8. */
const probabilities = new Map<number, number>(
  [...ids(0, 100).map((i) => [i, 0.01]), ...ids(100, 100).map((i) => [i, 0.1]), ...ids(200, 50).map((i) => [i, 0.2]), ...ids(250, 40).map((i) => [i, 0.6]), ...ids(290, 10).map((i) => [i, 0.9])] as [number, number][],
);

describe('what the second model is asked', () => {
  it('reads every unclear post nobody has read and up to 60 others, never one twice', () => {
    const read = new Set([200, 250, 0]);
    const asked = toRead(probabilities, read, [1, 250], 68);
    const unclear = ids(200, 90).filter((i) => !read.has(i));
    expect(unclear.every((i) => asked.includes(i))).toBe(true);
    const clear = asked.filter((i) => i < 200 || i >= 290);
    // 60 drawn, and the blind post under 0.05 that wasn’t among them.
    expect(clear.length).toBeGreaterThanOrEqual(60);
    expect(clear.length).toBeLessThanOrEqual(61);
    expect(clear).toContain(1);
    expect(clear.filter((i) => i >= 290)).toHaveLength(10);
    expect(asked).not.toContain(0);
    expect(asked).not.toContain(250);
    expect(new Set(asked).size).toBe(asked.length);
    expect(toRead(probabilities, read, [1, 250], 68)).toEqual(asked);
  });
});

describe('the blind draw', () => {
  it('takes 15 of each of four bands, all of a band that has fewer, mixed in order', () => {
    const few = new Map([...probabilities].filter(([i]) => i < 250 || i >= 295));
    const draw = blindDraw(few, 68);
    expect(draw).toHaveLength(15 + 15 + 15 + 5);
    expect(bandsOfDraw(draw.map((i) => few.get(i)!))).toEqual({ '0.5 and up': 5, '0.15 to 0.5': 15, '0.05 to 0.15': 15, 'under 0.05': 15 });
    const bands = draw.map((i) => few.get(i)!);
    expect(bands).not.toEqual([...bands].sort());
    expect(bands).not.toEqual([...bands].sort().reverse());
  });
});

describe('the truth', () => {
  const verdicts = new Map<number, boolean>([...ids(200, 100).map((i) => [i, i % 2 === 0] as [number, boolean]), ...ids(100, 20).map((i) => [i, i < 104] as [number, boolean]), ...ids(0, 10).map((i) => [i, false] as [number, boolean])]);

  it('is what the second model says, and for a post nobody read under 0.15 none or the share of the draw', () => {
    const none = fullAnswers(probabilities, verdicts, 1, 'none');
    expect(none.get(200)).toBe(true);
    expect(none.get(201)).toBe(false);
    expect([...ids(120, 80), ...ids(10, 90)].some((i) => none.get(i))).toBe(false);
    const drawn = fullAnswers(probabilities, verdicts, 1, 'drawn');
    // 4 of 20 read from 0.05 said yes: about 16 of the other 80, and none under 0.05.
    const found = ids(120, 80).filter((i) => drawn.get(i)).length;
    expect(found).toBeGreaterThan(6);
    expect(found).toBeLessThan(30);
    expect(ids(10, 90).some((i) => drawn.get(i))).toBe(false);
    expect(fullAnswers(probabilities, verdicts, 1, 'drawn')).toEqual(drawn);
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
