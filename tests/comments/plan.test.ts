import { describe, expect, it } from 'vitest';
import { planned } from '../../src/server/comments/choose.js';
import { estimate } from '../../src/server/comments/estimate.js';
import { blocksOf, capOf, reading, requestsFor } from '../../src/server/comments/plan.js';
import type { PostToRead } from '../../src/server/db/comments.js';
import type { CommentChoice } from '../../src/shared/comments.js';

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

  it('stop when an answer brings nothing older than the one before', () => {
    const post = reading('newest', 300, limits({ perPost: 300 }));
    const page = (offsetRank: number) => ({ count: 300, comments: [], offsetRank, length: 100, lastId: 201, older: true });
    post.next();
    post.take(page(0));
    post.next();
    post.take(page(100));
    expect(post.next()).toBeNull();
  });

  it('are whole pages when everything is wanted', () => {
    expect(requestsFor('spread', 150, limits({ perPost: 200 }))).toEqual([{ addOffset: 0, limit: 100 }, { addOffset: 0, limit: 100 }]);
    expect(requestsFor('newest', 1000, limits({ perPost: 1000 }))).toHaveLength(10);
  });
});

describe('the estimate where numbers of comments are missing', () => {
  const choice = (over: Partial<CommentChoice> = {}): CommentChoice => ({ choose: 'spread', share: null, posts: 'all', perPost: 100, total: 5000, ...over });
  const post = (postId: number, comments: number | null): PostToRead => ({
    postId, msgId: postId, date: postId, channelTgId: '1', username: 'harbour', comments, countsKnown: comments !== null,
  });

  /** What the job sends once it has asked: the channel, a request for each missing number, and the posts in their new order. */
  function sent(posts: PostToRead[], real: Map<number, number>, c: CommentChoice): number {
    let requests = 1 + posts.filter((p) => p.comments === null).length;
    let remaining = c.total;
    for (const { number } of planned(posts.map((p) => ({ ...p, comments: p.comments ?? real.get(p.postId)! })), c)) {
      if (remaining <= 0 || !number) continue;
      const limits = { perPost: c.perPost, share: c.share, remaining };
      requests += requestsFor(c.choose, number, limits).length;
      remaining -= Math.min(number, capOf(number, limits));
    }
    return requests;
  }

  it('counts a post without a number also when the known ones could use up the limit: it may have more than they', () => {
    const posts = [post(1, 90), post(2, null)];
    const c = choice({ total: 77 });
    expect(sent(posts, new Map([[2, 4607]]), c)).toBe(7);
    expect(estimate(posts, c, 1).requests).toBeGreaterThanOrEqual(7);
  });

  it('counts each channel once, and none whose posts the limit for the whole fetch leaves out', () => {
    const inChannel = (postId: number, comments: number | null, channelTgId: string) => ({ ...post(postId, comments), channelTgId });
    // The first post takes the whole limit, so the other channel is never asked for.
    expect(estimate([inChannel(1, 90, '1'), inChannel(2, 80, '2')], choice({ total: 90 }), 1).requests).toBe(2);
    // Two channels and two numbers to ask for, then five blocks for each post.
    expect(estimate([inChannel(3, null, '3'), inChannel(4, null, '4')], choice(), 1).requests).toBe(2 + 2 + 2 * 5);
  });

  it.each(['spread', 'newest', 'most'] as const)('for %s is no less than what is sent, whatever the numbers turn out to be', (choose) => {
    for (const total of [1, 77, 100, 250, 1000]) {
      for (const share of [null, 1, 10]) {
        for (const posts of ['all', 'most'] as const) {
          const c = choice({ choose, total, share, posts, most: 3 });
          const kept = [post(1, 90), post(2, null), post(3, 4000), post(4, null), post(5, null), post(6, 300)];
          for (const numbers of [[0, 0, 0], [1, 2, 3], [101, 101, 101], [99, 5000, 350], [4607, 10_000, 1001]]) {
            const real = new Map([2, 4, 5].map((id, i) => [id, numbers[i]!]));
            expect(estimate(kept, c, 1).requests, JSON.stringify({ c, numbers })).toBeGreaterThanOrEqual(sent(kept, real, c));
          }
        }
      }
    }
  });

  it('says how many posts no comment can be read of, as their channel has no public name', () => {
    const posts = [post(1, 40), { ...post(2, 12), username: null }, post(3, 0)];
    expect(estimate(posts, choice(), 1)).toMatchObject({ comments: 40, unnamed: 1 });
    expect(estimate([posts[0]!], choice(), 1).unnamed).toBeUndefined();
    // Nobody will ask for the number of such a post, so nothing of the estimate waits for it.
    const unknown = { ...post(4, null), username: null };
    expect(estimate([unknown], choice(), 1)).toMatchObject({ comments: 0, requests: 0, atMost: false, unnamed: 1 });
    expect(estimate([posts[0]!, unknown], choice({ posts: 'most', most: 1 }), 1)).toMatchObject({ posts: 1, comments: 40, atMost: false, unnamed: 1 });
  });

  it('takes the limit for the whole fetch into account: only so many posts can be long ones', () => {
    const posts = Array.from({ length: 3000 }, (_, i) => post(i, null));
    // The channel, a number for each, fifty posts of 100 comments in five blocks, and one page for each other.
    expect(estimate(posts, choice(), 1)).toMatchObject({ requests: 1 + 3000 + 50 * 5 + 2950, comments: 5000, atMost: true });
  });

  it('is worked out at once also for limits that are set to a million', () => {
    const posts = Array.from({ length: 20 }, (_, i) => post(i, null));
    const before = process.cpuUsage();
    estimate(posts, choice({ perPost: 1_000_000, total: 1_000_000 }), 1);
    expect(process.cpuUsage(before).user / 1e6).toBeLessThan(2);
  });
});
