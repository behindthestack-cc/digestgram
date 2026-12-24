import { describe, expect, it } from 'vitest';
import { fewAccounts } from '../src/shared/commentAccounts.js';
import { channelsOf, findFromParams, findIn, findPosts, findToParams, NO_FIND, type Find } from '../src/shared/commentFind.js';
import { reactionOf, reactionParts, type CountedComment, type OwnTally, type Reaction, type Stance } from '../src/shared/commentNumbers.js';

/** Which posts of a set a filter and a sorting mean (#123). The oracle counts them slowly and plainly. */

interface Made {
  support?: number;
  oppose?: number;
  mixed?: number;
  unrelated?: number;
  unsure?: number;
  hostile?: number;
}

const rules = { postHasText: true, hostileFrom: 0.6, sureFrom: 0.6 };
function reactionWith(made: Made): Reaction {
  const comments: CountedComment[] = [];
  const add = (n: number, stance: Stance, confidence = 0.9) => {
    for (let i = 0; i < n; i++) comments.push({ sender: 'commenter', text: true, stance, confidence, hostile: 0 });
  };
  add(made.support ?? 0, 'support');
  add(made.oppose ?? 0, 'oppose');
  add(made.mixed ?? 0, 'mixed');
  add(made.unrelated ?? 0, 'unrelated');
  add(made.unsure ?? 0, 'support', 0.2);
  comments.slice(0, made.hostile ?? 0).forEach((c) => (c.hostile = 0.9));
  return reactionOf(comments, rules);
}

const post = (postId: number, made: Made, more: { channelId?: string; total?: number } = {}) => ({
  postId,
  channelId: more.channelId ?? 'a',
  channelTitle: `Channel ${more.channelId ?? 'a'}`,
  total: more.total ?? Object.values(made).reduce((a, b) => a + b, 0),
  read: Object.values({ ...made, hostile: 0 }).reduce((a, b) => a + b, 0),
  reaction: reactionWith(made),
  own: [] as OwnTally[],
});

const ids = (list: { postId: number }[]) => list.map((p) => p.postId);
const find = (posts: ReturnType<typeof post>[], f: Partial<Find>) => {
  const r = findPosts(posts, { ...NO_FIND, ...f });
  return { found: ids(r.found), left: r.left.map((l) => [l.post.postId, l.why]) };
};

describe('the ready filters that compare counts', () => {
  const posts = [
    post(1, { oppose: 3, support: 2, unrelated: 15 }), // 20 judged, 5 for or against
    post(2, { oppose: 3, support: 1, unrelated: 16 }), // only 4
    post(3, { oppose: 3, support: 2, unrelated: 14 }), // 19 judged
    post(4, { oppose: 3, support: 3, unrelated: 14 }), // as many for as against: a "no", not left out
    post(5, { support: 1, oppose: 3, mixed: 5, unsure: 15 }), // mixed ones are neither for nor against
    post(6, { support: 4, oppose: 1, unsure: 15 }),
  ];
  it('"more against than for" from 20 judged and 5 for or against', () => {
    expect(find(posts, { ready: 'against' })).toEqual({ found: [1], left: [[2, 'sides'], [3, 'judged'], [5, 'sides']] });
  });
  it('"more for than against" the other way round', () => {
    expect(find(posts, { ready: 'for' })).toEqual({ found: [6], left: [[2, 'sides'], [3, 'judged'], [5, 'sides']] });
  });
  it('"more for, but with hostile comments" needs 3 hostile ones', () => {
    const list = [post(1, { support: 10, unrelated: 10, hostile: 3 }), post(2, { support: 10, unrelated: 10, hostile: 2 })];
    expect(find(list, { ready: 'for-hostile' })).toEqual({ found: [1], left: [] });
  });
  it('"many hostile comments" is a share with a chosen limit, from 20 judged', () => {
    const list = [
      post(1, { unrelated: 20, hostile: 4 }),
      post(2, { unrelated: 20, hostile: 3 }),
      post(3, { unrelated: 19, hostile: 19 }),
    ];
    expect(find(list, { ready: 'hostile', hostile: 20 })).toEqual({ found: [1], left: [[3, 'judged']] });
    expect(find(list, { ready: 'hostile', hostile: 15 }).found).toEqual([1, 2]);
  });
});

describe('a share and a number of comments', () => {
  const posts = [
    post(1, { oppose: 12, unrelated: 8 }),
    post(2, { oppose: 2, unsure: 18 }),
    post(3, { oppose: 19 }),
    post(4, { support: 20 }, { total: 500 }),
  ];
  it('"at least 60 % oppose" is of all judged, the unsure ones included', () => {
    expect(find(posts, { share: { of: 'oppose', from: 60 } })).toEqual({ found: [1], left: [[3, 'judged']] });
    expect(find(posts, { share: { of: 'unsure', from: 90 } }).found).toEqual([2]);
    expect(find(posts, { share: { of: 'support', from: 1 } }).found).toEqual([4]);
  });
  it('by number of comments, which no post is left out of', () => {
    expect(find(posts, { least: 100 })).toEqual({ found: [4], left: [] });
  });
  it('a post that the number excludes is not also left out', () => {
    expect(find(posts, { least: 20, share: { of: 'oppose', from: 60 } })).toEqual({ found: [1], left: [] });
  });
  it('sorts by a share, the highest first, and leaves out posts under 20', () => {
    expect(find(posts, { sort: 'oppose' })).toEqual({ found: [1, 2, 4], left: [[3, 'judged']] });
    expect(find(posts, { sort: 'oppose', asc: true }).found).toEqual([4, 2, 1]);
    expect(find(posts, { sort: 'comments' })).toEqual({ found: [4, 1, 2, 3], left: [] });
    expect(find(posts, { asc: true })).toEqual({ found: [3, 1, 2, 4], left: [] });
  });
  it('a post that fails one condition is a "no", also where another can’t be said', () => {
    const own = post(5, { support: 12, oppose: 8 });
    expect(find([own], { ready: 'against', sort: 'q:cq_a:yes' })).toEqual({ found: [], left: [] });
    expect(find([own], { ready: 'for', sort: 'q:cq_a:yes' })).toEqual({ found: [], left: [[5, 'answers']] });
  });
  it('sorts by the share as it is shown', () => {
    // 47 of 140 are 33.57 % and 7 of 21 are 33.33 %, but so that the parts add up to 100 they are shown as 33 and 34.
    const list = [post(1, { support: 47, oppose: 47, unrelated: 46 }), post(2, { oppose: 7, mixed: 7, unrelated: 7 })];
    const shown = (p: (typeof list)[number]) => reactionParts(p.reaction).find((part) => part.key === 'oppose')!.percent;
    const { found } = findPosts(list, { ...NO_FIND, sort: 'oppose' });
    expect(found.map(shown)).toEqual(found.map(shown).sort((a, b) => b! - a!));
  });
});

describe('against a plain count, in sets where most sided comments are unsure', () => {
  let seed = 11;
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const posts = Array.from({ length: 400 }, (_, i) =>
    post(i + 1, {
      support: next(5),
      oppose: next(5),
      mixed: next(2),
      unrelated: next(20),
      unsure: next(30),
      hostile: next(8),
    }),
  );
  const plain = (p: (typeof posts)[number]) => {
    const r = p.reaction;
    return { judged: r.support + r.oppose + r.mixed + r.unrelated + r.unsure, sided: r.support + r.oppose, r };
  };

  it('the ready filters', () => {
    for (const [ready, is] of [
      ['against', (r: Reaction) => r.oppose > r.support],
      ['for', (r: Reaction) => r.support > r.oppose],
      ['for-hostile', (r: Reaction) => r.support > r.oppose && r.hostile >= 3],
    ] as const) {
      const applies = posts.filter((p) => plain(p).judged >= 20 && plain(p).sided >= 5);
      const got = findPosts(posts, { ...NO_FIND, ready });
      const expected = applies.filter((p) => is(p.reaction)).sort((a, b) => b.total - a.total || a.postId - b.postId);
      expect(ids(got.found), ready).toEqual(ids(expected));
      expect(got.left.length).toBe(posts.length - applies.length);
      expect(got.found.length).toBeGreaterThan(0);
    }
  });

  it('a share, as the post shows it', () => {
    for (const of of ['support', 'oppose', 'mixed', 'unsure'] as const) {
      for (const from of [1, 10, 60]) {
        const applies = posts.filter((p) => plain(p).judged >= 20);
        const got = findPosts(posts, { ...NO_FIND, share: { of, from } });
        // The shown percentages round, so they may differ from the exact share by under one point.
        const exact = (p: (typeof posts)[number]) => (p.reaction[of] * 100) / plain(p).judged;
        for (const p of applies) {
          if (exact(p) >= from + 1) expect(ids(got.found)).toContain(p.postId);
          if (exact(p) <= from - 1) expect(ids(got.found)).not.toContain(p.postId);
        }
        expect(got.left.length).toBe(posts.length - applies.length);
      }
    }
  });
});

describe('a question of the user’s own', () => {
  const answered = (postId: number, yes: number, no: number, without = 0) => ({
    ...post(postId, { unrelated: 20 }),
    own: [{ id: 'cq_a', answered: yes + no, without, open: 0, counts: { yes, no } }],
  });
  const posts = [answered(1, 12, 8), answered(2, 11, 9), answered(3, 19, 0, 1), answered(4, 30, 70), post(5, { unrelated: 20 })];
  it('filters and sorts by the share of a value, from 20 answers to that question', () => {
    const share = { of: 'q:cq_a:yes' as const, from: 56 };
    expect(find(posts, { share })).toEqual({ found: [1], left: [[3, 'answers'], [5, 'answers']] });
    expect(find(posts, { sort: 'q:cq_a:no' }).found).toEqual([4, 2, 1]);
  });
  it('adds up over the posts of a channel', () => {
    expect(channelsOf(posts)[0]!.own).toEqual([{ id: 'cq_a', answered: 159, without: 1, open: 0, counts: { yes: 72, no: 87 } }]);
  });
  it('stands in the address by the question’s id and the value’s key', () => {
    const all: Find = { ...NO_FIND, share: { of: 'q:cq_a:o1', from: 5 }, sort: 'q:cq_a:none' };
    expect(findFromParams(findToParams(all))).toEqual(all);
  });
});

describe('the address', () => {
  it('holds a filter and a sorting and gives them back', () => {
    const all: Find = {
      ready: 'hostile',
      hostile: 35,
      share: { of: 'oppose', from: 60 },
      least: 100,
      sort: 'unsure',
      asc: true,
      showLeft: true,
      post: 7,
    };
    expect(findFromParams(findToParams(all))).toEqual(all);
    expect(findToParams(NO_FIND).toString()).toBe('');
  });
  it('asks nothing by a question or a value that the set doesn’t have', () => {
    const questions = [{ id: 'cq_a', kind: 'yesno' as const, words: 'Calls to act?', options: [], values: [{ key: 'yes', words: 'yes' }] }];
    const of = (value: string) => findIn(findFromParams(new URLSearchParams(`share=q:${value}:10&sort=q:${value}&dir=asc`)), questions);
    expect(of('cq_a:yes')).toMatchObject({ share: { of: 'q:cq_a:yes', from: 10 }, sort: 'q:cq_a:yes' });
    for (const other of ['cq_b:yes', 'cq_a:o1', '__proto__:yes']) expect(of(other), other).toEqual({ ...NO_FIND, asc: true });
  });
  it('takes nothing that isn’t one of its own words', () => {
    const odd = new URLSearchParams('show=all&sort=commenter&share=commenter:5&least=x&post=-1&commenter=3&who=3&number=3&q=Commenter+3');
    expect(findFromParams(odd)).toEqual(NO_FIND);
  });
});

describe('channels', () => {
  it('put together the comments of their posts, and say how many posts and comments are behind', () => {
    const list = [
      post(1, { oppose: 5 }, { channelId: 'a' }),
      post(2, { support: 15, unsure: 5 }, { channelId: 'a' }),
      post(3, { support: 3 }, { channelId: 'b' }),
      post(4, {}, { channelId: 'b' }),
    ];
    expect(channelsOf(list).map((c) => [c.channelId, c.posts, c.reaction.judged, c.reaction.oppose])).toEqual([
      ['a', 2, 25, 5],
      ['b', 1, 3, 0],
    ]);
  });
});

describe('few accounts', () => {
  /** `top` counts of the busiest accounts, the rest written one each. */
  const counts = (of: number, ...top: number[]) => [...top, ...Array<number>(of - top.reduce((a, b) => a + b, 0)).fill(1)];
  it('is said above a third, not at exactly a third', () => {
    for (const of of [21, 99, 300]) {
      const third = of / 3;
      expect(fewAccounts(counts(of, third - 2, 1, 1)), `${of}`).toBeNull();
      expect(fewAccounts(counts(of, third - 1, 1, 1))).toMatchObject({ wrote: third + 1, of });
    }
    expect(fewAccounts(counts(20, 4, 1, 1))).toBeNull(); // 6 of 20
    expect(fewAccounts(counts(20, 5, 1, 1))).toEqual({ top: [5, 1, 1], wrote: 7, of: 20 });
    expect(fewAccounts(counts(300, 98, 1, 1))).toBeNull(); // 100 of 300
    expect(fewAccounts(counts(300, 99, 1, 1))).toMatchObject({ wrote: 101 });
  });
  it('never under 20 comments', () => {
    expect(fewAccounts(counts(19, 19))).toBeNull();
    expect(fewAccounts(counts(19, 10, 5, 4))).toBeNull();
    expect(fewAccounts(counts(20, 20))).toEqual({ top: [20], wrote: 20, of: 20 });
  });
});
