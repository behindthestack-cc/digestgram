import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CommentPage, CommentPostView, CommentSetView, CommentView, CommentWay } from '../../src/shared/comments.js';
import { commentsApp } from '../helpers/commentsApp.js';
import { seedSelection, type SeedChannel } from '../helpers/commentedSelection.js';
import type { CommentSpec, ThreadOptions } from '../helpers/fake-comments-telegram.js';
import { appOf } from '../helpers/appOf.js';

/** The ways of choosing comments, and the estimate of a fetch (#120), with the fake Telegram. */

let t: Awaited<ReturnType<typeof commentsApp>>;
beforeAll(async () => {
  t = await commentsApp(async () => {
    const { registerRuns } = await import('../../src/server/api/runs.js');
    const { registerComments } = await import('../../src/server/comments/routes.js');
    return appOf(registerRuns, registerComments);
  });
});
afterAll(() => t.close());

let next = 0;
async function selection(posts: SeedChannel['posts']) {
  const n = ++next;
  const made = await seedSelection(t.fake, [{ username: `lagoon${n}`, tgId: `${2000 + n}`, posts }]);
  return { ...made, channel: `lagoon${n}`, id: (msgId: number) => made.postId(`lagoon${n}/${msgId}`) };
}
/** Comments of people only, without reactions and answering the post. */
const plain = (size: number, over: (i: number) => CommentSpec = () => ({})): ThreadOptions => ({
  comments: Array.from({ length: size }, (_, i) => ({ sender: 'person', who: i % 9, replyTo: null, reactions: [], text: `Comment ${i}`, ...over(i) })),
});

async function all(setId: string, postId: number): Promise<CommentView[]> {
  const out: CommentView[] = [];
  let before: number | null = null;
  do {
    const { body }: { body: CommentPage } = await t.json('GET', `/api/comments/${setId}/posts/${postId}${before === null ? '' : `?before=${before}`}`);
    out.push(...body.comments);
    before = body.next;
  } while (before !== null);
  return out;
}
/** The places of the stored comments, oldest = 0, the newest first. */
const places = async (setId: string, postId: number) => (await all(setId, postId)).map((c) => c.place - 1);
const range = (from: number, length: number) => Array.from({ length }, (_, i) => from + i).reverse();
const gets = (from: number) => t.fake.requests().slice(from).filter((r) => r.name === 'messages.GetReplies');

const SIZES = [0, 1, 19, 20, 99, 100, 101, 1000, 10_000];
/** Where the blocks of the spread begin, as places, for 100 comments of a longer thread. */
const spreadPlaces = (n: number) =>
  [0, 1, 2, 3, 4].flatMap((k) => range(n - 20 - Math.round((k * (n - 20)) / 4), 20));

describe.each(['spread', 'newest', 'most'] as const)('choosing %s', (way: CommentWay) => {
  it.each(SIZES)('a thread of %i comments: the number, the places, none twice, the requests of the estimate', async (size) => {
    const { selectionId, id } = await selection([{ msgId: 1, comments: size, thread: plain(size, (i) => (way === 'most' ? { reactions: i % 7 === 0 ? [i % 50] : [] } : {})) }]);
    const choice = { choose: way };
    const estimate = (await t.json('POST', `/api/selections/${selectionId}/comments/estimate`, choice)).body;
    const before = t.fake.requests().length;
    const { run, set, setId } = await t.fetchComments(selectionId, choice);
    expect(run.status).toBe('done');
    const requests = t.fake.requests().length - before;
    expect(requests).toBe(estimate.requests);
    expect(set.extraRequests).toBe(0);
    const want = Math.min(size, 100);
    expect(estimate.comments).toBe(want);
    const stored = await places(setId, id(1));
    expect(stored).toHaveLength(want);
    expect(new Set(stored).size).toBe(want);
    expect(set.comments).toBe(want);
    if (way === 'newest') expect(stored).toEqual(range(size - want, want));
    if (way === 'spread') expect(stored).toEqual(size <= 100 ? range(0, size) : spreadPlaces(size));
    // The oldest thousand only.
    if (way === 'most') expect(stored.every((p) => p < 1000)).toBe(true);
    const post: CommentPostView | undefined = set.posts[0];
    if (size > 0) expect(post).toMatchObject({ read: want, total: size });
    expect(set.settings).toMatchObject({ choose: way, share: null });
  });
});

describe('a server that cuts a jump short', () => {
  it.each([3, 30, 90, 400])('by %i comments is noticed, and the blocks hold the right comments', async (short) => {
    const { selectionId, id, channel } = await selection([{ msgId: 1, comments: 1000, thread: { ...plain(1000), jumpShortfall: short } }]);
    const estimate = (await t.json('POST', `/api/selections/${selectionId}/comments/estimate`, {})).body;
    const before = t.fake.requests().length;
    const { run, set, setId } = await t.fetchComments(selectionId);
    expect(run.status).toBe('done');
    const stored = await places(setId, id(1));
    expect(stored).toEqual(spreadPlaces(1000));
    const comments = await all(setId, id(1));
    expect(comments.map((c) => c.text)).toEqual(stored.map((p) => `Comment ${p}`));
    expect(set.posts[0]).toMatchObject({ read: 100, state: 'read' });
    const requests = t.fake.requests().length - before;
    expect(requests).toBeGreaterThan(estimate.requests);
    expect(set.extraRequests).toBe(requests - estimate.requests);
    expect(channel).toBeTruthy();
  });

  it('is noticed also when only the jump to the last block was cut short', async () => {
    // Two comments are the newest and the oldest: one jump, and nothing after it that would say where it was.
    const { selectionId, id } = await selection([{ msgId: 1, comments: 1000, thread: { ...plain(1000), jumpShortfall: 300 } }]);
    const { setId } = await t.fetchComments(selectionId, { perPost: 2 });
    expect((await all(setId, id(1))).map((c) => c.text)).toEqual(['Comment 999', 'Comment 0']);
  });

  /** Of 2,000 comments the two with reactions are chosen, however much too early the jump to the oldest 1,000 begins. */
  async function mostWithJumpCutShort(short: number) {
    const { selectionId, id } = await selection([
      { msgId: 1, comments: 2000, thread: { ...plain(2000, (i) => ({ reactions: i === 990 || i === 5 ? [9] : [] })), jumpShortfall: short } },
    ]);
    const { setId, set } = await t.fetchComments(selectionId, { choose: 'most', perPost: 2 });
    expect(await places(setId, id(1))).toEqual([990, 5]);
    expect(set.posts[0]).toMatchObject({ pool: 1000, total: 2000 });
  }

  it('under "most reactions" changes nothing about what is chosen', () => mostWithJumpCutShort(300));

  // Cut short by little, the first page reaches into the oldest 1,000, so its places have to be put right.
  it('by less than a page under "most reactions" keeps the places of the comments right', () => mostWithJumpCutShort(30));
});

describe('most reactions or replies', () => {
  it('finds a comment with many reactions among the oldest of a thread of 4,312, and says what it was chosen from', async () => {
    const { selectionId, id } = await selection([{ msgId: 1, comments: 4312, thread: plain(4312, (i) => ({ reactions: i === 12 ? [118] : i === 4300 ? [500] : [] })) }]);
    const before = t.fake.requests().length;
    const { set, setId } = await t.fetchComments(selectionId, { choose: 'most', perPost: 3 });
    // The newest 3,312 are not looked at, also the one with the most reactions of all.
    expect((await places(setId, id(1))).includes(12)).toBe(true);
    expect((await places(setId, id(1))).every((p) => p < 1000)).toBe(true);
    expect(set.posts[0]).toMatchObject({ read: 3, total: 4312, pool: 1000, whole: false });
    expect(gets(before)).toHaveLength(10);
  });

  it('ranks by reactions plus answers among those read, the older first when equal, and ranks no bot, admin or channel', async () => {
    const comments: CommentSpec[] = [
      { sender: 'person', who: 0, replyTo: null, reactions: [2] },
      { sender: 'bot', replyTo: null, reactions: [50] },
      { sender: 'self', replyTo: null, reactions: [50] },
      { sender: 'nobody', replyTo: null, reactions: [50] },
      { sender: 'person', who: 1, replyTo: null, reactions: [] },
      { sender: 'person', who: 2, replyTo: null, reactions: [2] },
      { sender: 'person', who: 3, replyTo: null, reactions: [1] },
    ];
    const { selectionId, id, channel } = await selection([{ msgId: 1, comments: 10, thread: { comments } }]);
    // Three answers to the one without reactions.
    const ids = t.fake.threadIds(channel, 1);
    t.fake.arrive(channel, 1, 3);
    for (const [i, at] of [7, 8, 9].entries()) comments[at] = { sender: 'person', who: 4 + i, replyTo: ids[4]!, reactions: [] };
    const { set, setId } = await t.fetchComments(selectionId, { choose: 'most', perPost: 3 });
    const chosen = await all(setId, id(1));
    expect(chosen.map((c) => [c.place - 1, c.reactions, c.replies])).toEqual([[5, 2, 0], [4, 0, 3], [0, 2, 0]]);
    expect(set.comments).toBe(3);
  });
});

describe('a thread with a service message in it', () => {
  it.each(['spread', 'newest', 'most'] as const)('for %s is known as read whole when it was', async (choose) => {
    const { selectionId } = await selection([{ msgId: 1, comments: 30, thread: plain(30, (i) => (i === 4 ? { holds: 'service' } : {})) }]);
    const { set } = await t.fetchComments(selectionId, { choose });
    expect(set.posts[0]).toMatchObject({ read: 29, total: 30, whole: true });
  });
});

describe('what is kept of comments that were read and not chosen', () => {
  it('is only what a chosen comment answers, beside it and in no number', async () => {
    const comments: CommentSpec[] = Array.from({ length: 30 }, (_, i) => ({ sender: 'person' as const, who: i, replyTo: null, reactions: [], text: `Comment ${i}` }));
    const { selectionId, collectionId, id, channel } = await selection([{ msgId: 1, comments: 30, thread: { comments } }]);
    const ids = t.fake.threadIds(channel, 1);
    comments[29] = { ...comments[29], replyTo: ids[2]!, reactions: [9] };
    comments[28] = { ...comments[28], replyTo: ids[27]!, reactions: [9] };
    comments[10] = { ...comments[10], replyTo: ids[2]! };
    const { set, setId } = await t.fetchComments(selectionId, { choose: 'most', perPost: 2 });
    expect(set.comments).toBe(2);
    expect(set.posts[0]).toMatchObject({ read: 2, total: 30, whole: true });
    const chosen = await all(setId, id(1));
    expect(chosen.map((c) => c.msgId)).toEqual([ids[29], ids[28]]);
    expect(chosen.map((c) => c.replyTo)).toMatchObject([
      { msgId: ids[2], read: false, quote: 'Comment 2', who: { kind: 'commenter' } },
      { msgId: ids[27], read: false, quote: 'Comment 27' },
    ]);
    const db = await import('../../src/server/db.js');
    const stored = db.getDb().prepare('SELECT msg_id, context, replies FROM comments WHERE set_id = ? ORDER BY msg_id').all(setId);
    // Nothing else of the thirty that were read; the number of answers is of those read.
    expect(stored.map((r) => [Number(r.msg_id), r.context, r.replies])).toEqual([[ids[2], 1, 2], [ids[27], 1, 1], [ids[28], 0, 0], [ids[29], 0, 0]]);
    expect(db.getDb().prepare('SELECT count(*) AS n FROM commenters WHERE collection_id = ?').get(collectionId)!.n).toBe(4);
  });
});

describe('a share of a post’s comments', () => {
  it('of 10% with a limit of 100 reads 100 of 4,312 and 5 of 50', async () => {
    const { selectionId, id } = await selection([
      { msgId: 1, comments: 4312, thread: plain(4312) },
      { msgId: 2, comments: 50, thread: plain(50) },
    ]);
    const choice = { share: 10, perPost: 100 };
    const estimate = (await t.json('POST', `/api/selections/${selectionId}/comments/estimate`, choice)).body;
    expect(estimate).toMatchObject({ comments: 105, posts: 2, atMost: false });
    const before = t.fake.requests().length;
    const { set, setId } = await t.fetchComments(selectionId, choice);
    expect(set.posts.map((p: CommentPostView) => [p.msgId, p.read])).toEqual([[1, 100], [2, 5]]);
    // The five of the fifty are spread over them.
    expect(await places(setId, id(2))).toEqual([49, 37, 24, 12, 0]);
    expect(t.fake.requests().length - before).toBe(estimate.requests);
    expect(set.settings.share).toBe(10);
  });

  it.each([0, 101, 2.5, 'ten'])('refuses a share of %s', async (share) => {
    const { selectionId } = await selection([{ msgId: 1, comments: 0 }]);
    expect((await t.json('POST', `/api/selections/${selectionId}/comments`, { share })).status).toBe(400);
  });
});

describe('two sets with different settings', () => {
  it('stand next to each other, and each says how it was made', async () => {
    const { selectionId } = await selection([{ msgId: 1, comments: 40, thread: plain(40) }]);
    await t.fetchComments(selectionId, { perPost: 10 });
    await t.fetchComments(selectionId, { choose: 'most', perPost: 20, share: 25 });
    const { sets } = (await t.json('GET', `/api/selections/${selectionId}/comments`)).body;
    expect(sets.map((s: { settings: object; comments: number }) => [s.settings, s.comments])).toMatchObject([
      [{ choose: 'most', perPost: 20, share: 25 }, 10],
      [{ choose: 'spread', perPost: 10, share: null }, 10],
    ]);
  });
});

describe('a thread that changed since the walk', () => {
  it.each(['spread', 'newest', 'most'] as const)('for %s goes by the number of the first answer', async (way) => {
    const { selectionId, id } = await selection([{ msgId: 1, comments: 900, thread: plain(1500) }]);
    const before = t.fake.requests().length;
    const { set, setId } = await t.fetchComments(selectionId, { choose: way });
    // The newest are one page, which the first request brought whatever the walk had counted.
    if (way === 'newest') expect(gets(before)).toHaveLength(1);
    const stored = await places(setId, id(1));
    expect(set.posts[0]).toMatchObject({ read: 100, total: 1500 });
    if (way === 'spread') expect(stored).toEqual(spreadPlaces(1500));
    if (way === 'newest') expect(stored).toEqual(range(1400, 100));
    if (way === 'most') expect(stored.every((p) => p < 1000)).toBe(true);
    if (way === 'most') expect(set.posts[0].pool).toBe(1000);
  });

  it('that grew to just over a page still has the oldest comments in its spread', async () => {
    // The first page was to hold all of the 90; of the 130 it ends inside the fourth block.
    const { selectionId, id } = await selection([{ msgId: 1, comments: 90, thread: plain(130) }]);
    const { setId } = await t.fetchComments(selectionId);
    expect(await places(setId, id(1))).toEqual(spreadPlaces(130));
  });

  it.each(['spread', 'most'] as const)('for %s that shrank is chosen from what is there', async (way) => {
    const { selectionId, id } = await selection([{ msgId: 1, comments: 3000, thread: plain(1200) }]);
    const { run, set, setId } = await t.fetchComments(selectionId, { choose: way });
    expect(run.status).toBe('done');
    expect(await places(setId, id(1))).toHaveLength(100);
    if (way === 'most') expect(set.posts[0].pool).toBe(1000);
    else expect(await places(setId, id(1))).toEqual(spreadPlaces(1200));
  });

  it('that shrinks while it is read is read to its end, not asked for past it forever', async () => {
    const { selectionId, id, channel } = await selection([{ msgId: 1, comments: 1000, thread: plain(1000) }]);
    let removed = false;
    t.fake.beforeRequest((_n, request) => {
      // After the first block, all but the newest 100 go: the next jump lands past the end.
      if (request.msgId !== 1 || removed || !request.offsetId || t.fake.threadIds(channel, 1).length < 1000) return;
      removed = true;
      for (const gone of t.fake.threadIds(channel, 1).slice(0, 900)) t.fake.remove(channel, 1, gone);
    });
    const { run, set, setId } = await t.fetchComments(selectionId);
    expect(run.status).toBe('done');
    expect(set.posts[0].state).toBe('read');
    expect((await all(setId, id(1))).length).toBeGreaterThan(20);
  });

  it('that loses everything older than a page while it is read ends after one more request', async () => {
    const { selectionId, id, channel } = await selection([{ msgId: 1, comments: 300, thread: plain(300) }]);
    t.fake.beforeRequest((_n, request) => {
      if (request.msgId !== 1 || !request.offsetId || t.fake.threadIds(channel, 1).length < 300) return;
      for (const gone of t.fake.threadIds(channel, 1).slice(0, 200)) t.fake.remove(channel, 1, gone);
    });
    const before = t.fake.requests().length;
    const { run, setId } = await t.fetchComments(selectionId, { choose: 'newest', perPost: 300 });
    expect(run.status).toBe('done');
    expect(await all(setId, id(1))).toHaveLength(100);
    expect(gets(before)).toHaveLength(2);
  });

  it.each(['spread', 'newest', 'most'] as const)('for %s, with comments that arrive and go between any two requests, has none twice', async (way) => {
    for (let at = 1; at <= 11; at++) {
      const { selectionId, id, channel } = await selection([{ msgId: 1, comments: 2500, thread: plain(2500, (i) => ({ reactions: i % 3 ? [] : [i % 11] })) }]);
      let n = 0;
      t.fake.beforeRequest((_n, request) => {
        if (request.msgId !== 1 || t.fake.threadIds(channel, 1).length < 100 || ++n !== at) return;
        const ids = t.fake.threadIds(channel, 1);
        for (const gone of [ids[3], ids[500], ids[1200], ids[2000], ids.at(-2)]) t.fake.remove(channel, 1, gone!);
        t.fake.arrive(channel, 1, 7);
      });
      const { run, set, setId } = await t.fetchComments(selectionId, { choose: way, perPost: 300 });
      const comments = await all(setId, id(1));
      expect(run.status, `request ${at}`).toBe('done');
      expect(new Set(comments.map((c) => c.msgId)).size).toBe(comments.length);
      expect(comments.length).toBeGreaterThanOrEqual(290);
      expect(comments.length).toBeLessThanOrEqual(300);
      expect(set.posts[0].state).toBe('read');
    }
  }, 120_000);
});

describe('posts without a stored number of comments', () => {
  const old = (msgId: number, size: number) => ({ msgId, reactionsKnown: false, thread: plain(size) });

  it('are asked for it first, which the estimate counts, and the next set knows it', async () => {
    const { selectionId, id } = await selection([old(1, 3), old(2, 500), old(3, 0), { msgId: 4, comments: 7, thread: plain(7) }]);
    const estimate = (await t.json('POST', `/api/selections/${selectionId}/comments/estimate`, {})).body;
    expect(estimate.atMost).toBe(true);
    const before = t.fake.requests().length;
    const { set, setId } = await t.fetchComments(selectionId);
    expect(gets(before).slice(0, 3).map((r) => r.limit)).toEqual([1, 1, 1]);
    expect(set.posts.map((p: CommentPostView) => [p.msgId, p.state, p.read])).toEqual([[2, 'read', 100], [4, 'read', 7], [1, 'read', 3], [3, 'none', 0]]);
    expect(t.fake.requests().length - before).toBeLessThanOrEqual(estimate.requests);
    expect(set.extraRequests).toBe(0);
    expect(await places(setId, id(2))).toEqual(spreadPlaces(500));

    const again = (await t.json('POST', `/api/selections/${selectionId}/comments/estimate`, {})).body;
    expect(again).toMatchObject({ atMost: false, comments: 110 });
    const second = t.fake.requests().length;
    await t.fetchComments(selectionId);
    expect(t.fake.requests().length - second).toBe(again.requests);
  });

  it('take the posts with the most comments once every number is known', async () => {
    const { selectionId } = await selection([old(1, 3), old(2, 9), old(3, 5), { msgId: 4, comments: 7, thread: plain(7) }]);
    const choice = { posts: 'most', most: 2 };
    const estimate = (await t.json('POST', `/api/selections/${selectionId}/comments/estimate`, choice)).body;
    const before = t.fake.requests().length;
    const { set } = await t.fetchComments(selectionId, choice);
    expect(set.posts.map((p: CommentPostView) => p.msgId)).toEqual([2, 4]);
    expect(estimate).toMatchObject({ posts: 2, atMost: true });
    expect(t.fake.requests().length - before).toBeLessThanOrEqual(estimate.requests);
  });

  it('take no more posts than wanted when one of them can’t be asked, and list that one last', async () => {
    const { selectionId } = await selection([old(1, 3), old(2, 9), old(3, 5), { msgId: 4, comments: 7, thread: plain(7) }]);
    // After the search for the channel the newest post without a number is asked first.
    t.fake.failRequest(t.fake.requests().length + 2, 'MSG_ID_INVALID');
    const { set } = await t.fetchComments(selectionId, { posts: 'most', most: 1 });
    expect(set.posts.map((p: CommentPostView) => [p.msgId, p.state])).toEqual([[2, 'read'], [3, 'none']]);
  });
});

describe('the estimate', () => {
  it('is the requests at the rate of the config, with the channels found, and asks nothing', async () => {
    const { selectionId } = await selection([
      { msgId: 1, comments: 500, thread: plain(500) },
      { msgId: 2, comments: 0 },
      { msgId: 3, comments: 30, thread: plain(30) },
    ]);
    const before = t.fake.requests().length;
    const { body } = await t.json('POST', `/api/selections/${selectionId}/comments/estimate`, {});
    // The channel once, five blocks, one page.
    expect(body).toEqual({ posts: 3, requests: 7, seconds: 1, comments: 130, atMost: false });
    expect(t.fake.requests().length).toBe(before);
    expect((await t.json('POST', `/api/selections/${selectionId}/comments/estimate`, { total: 100 })).body).toMatchObject({ requests: 6, comments: 100 });
  });
});

describe('a cancel in the middle of a post', () => {
  it('keeps what was read of it', async () => {
    const { selectionId, id } = await selection([{ msgId: 1, comments: 1000, thread: plain(1000) }]);
    let runId = '';
    let cancel: Promise<unknown> | undefined;
    t.fake.beforeRequest(async (_n, request) => {
      if (request.msgId === 1 && runId && request.offsetId && !cancel) cancel = t.json('POST', `/api/runs/${runId}/cancel`);
      await cancel;
    });
    const started = await t.json('POST', `/api/selections/${selectionId}/comments`, {});
    runId = started.body.runId;
    expect((await t.ended(runId)).status).toBe('cancelled');
    // The first block and the one that was on its way, which nothing has proven yet.
    expect(await places(started.body.commentSetId, id(1))).toEqual(spreadPlaces(1000).slice(0, 40));
  });
});

describe('a post of “most reactions” that was stopped in the middle', () => {
  it('has nothing in the set and counts for nothing, because only the whole can be ranked', async () => {
    const { selectionId, id } = await selection([
      { msgId: 1, comments: 40, thread: plain(40) },
      { msgId: 2, comments: 900, thread: plain(900) },
    ]);
    // The channel, three pages of the longer post, then the connection goes.
    t.fake.failRequest(t.fake.requests().length + 5, 'CONNECTION');
    const { run, set, setId } = await t.fetchComments(selectionId, { choose: 'most' });
    expect(run.status).toBe('failed');
    expect(set.posts.map((p: CommentPostView) => [p.msgId, p.state, p.why, p.read])).toEqual([[2, 'partly', 'stopped', 0], [1, 'not_reached', null, 0]]);
    expect(await all(setId, id(2))).toEqual([]);
    expect(run.stats.comments).toMatchObject({ read: 0, postsWithComments: 0 });
  });
});

describe('the number of posts with comments', () => {
  it('is the same for the run and for the set, without the posts that gave none', async () => {
    const { selectionId } = await selection([
      { msgId: 1, comments: 40, thread: plain(40) },
      { msgId: 2, comments: 0 },
      { msgId: 3, comments: 6 },
      { msgId: 4, comments: 30, thread: plain(30) },
      { msgId: 5, comments: 20, thread: plain(20) },
    ]);
    const { run, set } = await t.fetchComments(selectionId, { total: 60 });
    expect(set.postsWithComments).toBe(2);
    expect(run.stats.comments).toMatchObject({ posts: 5, postsWithComments: 2 });
  });
});

describe('requests beyond the plan', () => {
  it('are stored with the set also when the job stops in the middle of a post', async () => {
    const { selectionId } = await selection([{ msgId: 1, comments: 1000, thread: { ...plain(1000), jumpShortfall: 30 } }]);
    // The channel and seven requests for the post, two more than its five blocks, then the connection goes.
    t.fake.failRequest(t.fake.requests().length + 9, 'CONNECTION');
    const { run, set } = await t.fetchComments(selectionId);
    expect(run.status).toBe('failed');
    expect(set.extraRequests).toBe(3);
  });
});
