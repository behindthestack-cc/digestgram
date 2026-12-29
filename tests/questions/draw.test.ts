import { describe, expect, it } from 'vitest';
import { drawPosts, otherDraw } from '../../src/server/questions/draw.js';
import type { ReaderPost } from '../../src/server/readers/split.js';
import { MAX_DRAW, TRIAL_POSTS } from '../../src/shared/trials.js';

/** The posts a trial reads (#110): a function of the selection's posts and a number, and of nothing else. */

const posts = (count: number): ReaderPost[] =>
  Array.from({ length: count }, (_, i) => ({
    postId: i + 1,
    channelTgId: String(1 + (i % 7)),
    msgId: 100 + i,
    channel: `Channel ${i % 7}`,
    date: 1_700_000_000 + i,
    text: `Post ${i}`,
  }));
const ids = (drawn: ReaderPost[]) => drawn.map((p) => p.msgId).sort((a, b) => a - b);

describe('the draw of a trial', () => {
  it('takes 20 posts that depend on the number only, not on the order or the ids the database gives', () => {
    const all = posts(300);
    const shuffled = [...all].reverse().map((p, i) => ({ ...p, postId: 1000 + i }));
    for (const number of [0, 7, 48_213, 999_999]) {
      const drawn = drawPosts(all, number);
      expect(drawn).toHaveLength(TRIAL_POSTS);
      expect(new Set(ids(drawn)).size).toBe(TRIAL_POSTS);
      expect(ids(drawPosts(shuffled, number))).toEqual(ids(drawn));
    }
  });

  it('keeps the posts it drew before the server was restarted', () => {
    // Written down once: a change of the draw would give a stored number other posts.
    expect(ids(drawPosts(posts(100), 5))).toMatchInlineSnapshot(`
      [
        102,
        106,
        109,
        114,
        119,
        121,
        128,
        132,
        134,
        137,
        143,
        148,
        152,
        156,
        161,
        165,
        173,
        175,
        198,
        199,
      ]
    `);
  });

  it('gives other posts for another number', () => {
    const all = posts(300);
    expect(ids(drawPosts(all, 1))).not.toEqual(ids(drawPosts(all, 2)));
    expect(ids(drawPosts(all, 1))).not.toEqual(ids(drawPosts(all, 123_456)));
  });

  it('gives the same posts in their own order, and no other number, where there are no others', () => {
    const all = posts(TRIAL_POSTS);
    expect(drawPosts(all, 5)).toEqual(all);
    expect(otherDraw(TRIAL_POSTS, 5)).toBe(5);
  });

  it('gives the last number there is as another one', () => {
    expect(otherDraw(3 * TRIAL_POSTS, MAX_DRAW - 1)).toBe(MAX_DRAW);
  });

  it('holds two origins of equal size in equal parts', () => {
    const originOf = (p: ReaderPost) => (p.msgId % 2 === 0 ? 'even' : 'odd');
    for (const number of [0, 1, 2, 3, 4]) {
      expect(drawPosts(posts(100), number, originOf).filter((p) => originOf(p) === 'even')).toHaveLength(TRIAL_POSTS / 2);
    }
  });

  it.each([40, 45, 200, 1015])('gives 20 others of %i posts, none of them drawn just before, as far as the draws go', (count) => {
    const all = posts(count);
    for (const number of [0, 1, 2, 77, 12_345]) {
      const next = otherDraw(count, number);
      expect(next).not.toBe(number);
      expect(ids(drawPosts(all, next)).filter((id) => ids(drawPosts(all, number)).includes(id))).toEqual([]);
    }
  });

  it.each([21, 30, 39])('gives as many others of %i posts as there are', (count) => {
    const all = posts(count);
    for (const number of [4, 5]) {
      const before = ids(drawPosts(all, number));
      const after = ids(drawPosts(all, otherDraw(count, number)));
      expect(after).toHaveLength(TRIAL_POSTS);
      expect(after.filter((id) => !before.includes(id))).toHaveLength(count - TRIAL_POSTS);
    }
  });

  it.each([21, 45, 60, 100, 1015])('has a number for others that can be sent, also at the largest number (%i posts)', (count) => {
    for (const number of [MAX_DRAW - 2, MAX_DRAW - 1, MAX_DRAW]) {
      const next = otherDraw(count, number);
      expect(next).not.toBe(number);
      expect(next).toBeGreaterThanOrEqual(0);
      expect(next).toBeLessThanOrEqual(MAX_DRAW);
    }
  });

  it('gives every post the same chance', () => {
    const all = posts(45);
    const drawn = new Map<number, number>();
    for (let number = 0; number < 4000; number++) for (const id of ids(drawPosts(all, number))) drawn.set(id, (drawn.get(id) ?? 0) + 1);
    // 4,000 draws of 20 in 45: 1,778 for each post, and the spread of chance is about 31.
    expect(drawn.size).toBe(45);
    expect(Math.min(...drawn.values())).toBeGreaterThan(1778 - 160);
    expect(Math.max(...drawn.values())).toBeLessThan(1778 + 160);
  });

  it.each([1, 12, 20])('takes all of %i posts, whatever the number', (count) => {
    const all = posts(count);
    expect(ids(drawPosts(all, 3))).toEqual(ids(all));
    expect(ids(drawPosts(all, 4))).toEqual(ids(all));
  });
});
