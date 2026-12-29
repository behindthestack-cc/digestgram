import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CommentPostView, CommentSetView } from '../../src/shared/comments.js';
import { commentsApp } from '../helpers/commentsApp.js';
import { seedSelection, type SeedChannel } from '../helpers/commentedSelection.js';
import { appOf } from '../helpers/appOf.js';

/**
 * Fetching the newest comments of the posts of a finished selection (#119), over the HTTP API with a
 * fake Telegram that answers as the real test showed.
 */

let t: Awaited<ReturnType<typeof commentsApp>>;
beforeAll(async () => {
  t = await commentsApp(async () => {
    const { registerRuns } = await import('../../src/server/api/runs.js');
    const { registerDeletion } = await import('../../src/server/api/deletion.js');
    const { registerComments } = await import('../../src/server/comments/routes.js');
    const { registerCommentFinding } = await import('../../src/server/comments/findRoutes.js');
    const { registerCommentExport } = await import('../../src/server/export/commentRoutes.js');
    return appOf(registerRuns, registerDeletion, registerComments, registerCommentFinding, registerCommentExport);
  });
});
afterAll(() => t.close());

let next = 0;
/** A selection over a channel of its own, so that the threads of one test are no other's. */
async function selection(posts: SeedChannel['posts'], more: SeedChannel[] = []) {
  const n = ++next;
  return seedSelection(t.fake, [{ username: `harbour${n}`, tgId: `${1000 + n}`, posts }, ...more]);
}
const eventsOf = async (runId: string): Promise<string[]> => (await import('../../src/server/db.js')).listEvents(runId).map((e) => e.message);
const postOf = (set: CommentSetView, postId: number): CommentPostView => set.posts.find((p) => p.postId === postId)!;

async function allComments(setId: string, postId: number) {
  const out: { msgId: number; text: string; place: number }[] = [];
  let before: number | null = null;
  do {
    const { body }: { body: { comments: typeof out; next: number | null } } = await t.json(
      'GET',
      `/api/comments/${setId}/posts/${postId}${before === null ? '' : `?before=${before}`}`,
    );
    out.push(...body.comments);
    before = body.next;
  } while (before !== null);
  return out;
}

describe('the view of a set, which its page asks for every two seconds while a run goes', () => {
  it('is not sent again while nothing changed, and is sent when something did', async () => {
    const { selectionId } = await selection([{ msgId: 3, comments: 30, thread: { size: 30 } }]);
    const { setId } = await t.fetchComments(selectionId);
    const url = `/api/comments/${setId}`;
    const first = await t.app.inject({ url });
    const tag = first.headers.etag as string;
    expect(tag).toMatch(/^W\/"[\w-]+"$/);
    const again = await t.app.inject({ url, headers: { 'if-none-match': tag } });
    expect(again.statusCode).toBe(304);
    expect(again.body).toBe('');
    const db = await import('../../src/server/db.js');
    db.getDb().prepare("UPDATE comment_sets SET status = 'incomplete' WHERE id = ?").run(setId);
    const changed = await t.app.inject({ url, headers: { 'if-none-match': tag } });
    expect(changed.statusCode).toBe(200);
    expect(changed.json().set.status).toBe('incomplete');
  });
});

describe('what an answer of the API tells the browser about storing', () => {
  it('is never to keep it on the disk, where comments would outlast their deletion', async () => {
    const { selectionId, postId } = await selection([{ msgId: 3, comments: 4, thread: { size: 4 } }]);
    const { setId } = await t.fetchComments(selectionId);
    const post = postId(`harbour${next}/3`);
    for (const url of ['', `/posts/${post}`, '/examples', '/export'].map((path) => `/api/comments/${setId}${path}`)) {
      const { statusCode, headers } = await t.app.inject({ url });
      expect({ url, statusCode, store: headers['cache-control'] }).toEqual({ url, statusCode: 200, store: 'no-store' });
    }
    const { headers } = await t.app.inject({ url: '/api/comments/cms_none' });
    expect(headers['cache-control']).toBe('no-store');
  });
});

describe('a fetch of the newest comments', () => {
  it.each([0, 1, 19, 20, 99, 100, 101, 1000])('stores a thread of %i comments whole and once', async (size) => {
    const { selectionId, postId } = await selection([{ msgId: 3, comments: size, thread: { size } }]);
    const { run, set, setId } = await t.fetchComments(selectionId, { perPost: 1000 });
    expect(run.status).toBe('done');
    const channel = `harbour${next}`;
    const post = postOf(set, postId(`${channel}/3`));
    expect(post.read).toBe(size);
    expect(set.status).toBe('finished');
    expect(post.state).toBe(size === 0 ? 'none' : 'read');
    const comments = await allComments(setId, post.postId);
    expect(comments.map((c) => c.msgId)).toEqual(size === 0 ? [] : t.fake.threadIds(channel, 3).reverse());
    expect(comments.map((c) => c.place)).toEqual(Array.from({ length: size }, (_, i) => size - i));
  });

  it('says how often it asked Telegram, the numbers of comments included', async () => {
    const { selectionId } = await selection([
      { msgId: 1, reactionsKnown: false, thread: { size: 250 } },
      { msgId: 2, reactionsKnown: false, thread: { size: 3 } },
    ]);
    const before = t.fake.requests().length;
    const { run } = await t.fetchComments(selectionId, { perPost: 250 });
    const sent = t.fake.requests().length - before;
    // One channel, two numbers, three blocks of the long thread and one of the short.
    expect(sent).toBe(7);
    expect(run.stats.comments).toMatchObject({ requests: 7, read: 253 });
    expect((await eventsOf(run.id)).filter((m) => m.includes('Telegram'))).toEqual(['7 requests to Telegram']);
  });

  it('says in its log what it read, and nothing about a cost it doesn’t have', async () => {
    const { selectionId } = await selection([{ msgId: 1, comments: 1, thread: { size: 1 } }]);
    const { run } = await t.fetchComments(selectionId);
    expect(await eventsOf(run.id)).toEqual(['Fetching comments', 'Post 1 of 1: 1 comment read', '2 requests to Telegram', 'Comments fetched: 1 comment, 1 post done']);
  });

  it('asks nothing for a post with 0 comments or none', async () => {
    const { selectionId } = await selection([{ msgId: 1, comments: 0 }, { msgId: 2, comments: 'none' }]);
    const before = t.fake.requests().length;
    const { set } = await t.fetchComments(selectionId);
    expect(set.posts.map((p: CommentPostView) => p.state)).toEqual(['none', 'none']);
    expect(t.fake.requests().slice(before)).toEqual([]);
  });

  it('loses nothing when pages are shorter than asked for, and reads no further than the number', async () => {
    const { selectionId, postId } = await selection([{ msgId: 4, comments: 150, thread: { size: 150, pageSize: (n) => 7 + (n % 3) } }]);
    const { set, setId } = await t.fetchComments(selectionId, { choose: 'newest', perPost: 120 });
    const channel = `harbour${next}`;
    const comments = await allComments(setId, postId(`${channel}/4`));
    expect(comments.map((c) => c.msgId)).toEqual(t.fake.threadIds(channel, 4).reverse().slice(0, 120));
    expect(set.posts[0].read).toBe(120);
  });

  it('serves the posts with the most comments first, up to the limit of the whole fetch', async () => {
    const { selectionId, postId } = await selection([
      { msgId: 1, comments: 5, thread: { size: 5 } },
      { msgId: 2, comments: 30, thread: { size: 30 } },
      { msgId: 3, comments: 8, thread: { size: 8 } },
      { msgId: 4, comments: 12, thread: { size: 12 } },
      { msgId: 5, comments: 99, thread: { size: 99 }, kept: false },
    ]);
    const { set } = await t.fetchComments(selectionId, { perPost: 20, total: 30 });
    const at = (msgId: number) => postOf(set, postId(`harbour${next}/${msgId}`));
    expect(set.posts.map((p: CommentPostView) => p.msgId)).toEqual([2, 4, 3, 1]);
    expect([2, 4, 3, 1].map((m) => [at(m).read, at(m).state, at(m).why])).toEqual([
      [20, 'read', null],
      [10, 'partly', 'total_limit'],
      [0, 'left_out', null],
      [0, 'left_out', null],
    ]);
  });

  it('does not put down to the limit of the whole fetch what the limit per post cut', async () => {
    const { selectionId } = await selection([{ msgId: 1, comments: 30, thread: { size: 30 } }]);
    const { set } = await t.fetchComments(selectionId, { perPost: 10, total: 10 });
    expect(set.posts[0]).toMatchObject({ read: 10, state: 'read', why: null });
  });

  it('takes the posts with the most comments, or the marked ones', async () => {
    const { selectionId, postId } = await selection([
      { msgId: 1, comments: 2, thread: { size: 2 } },
      { msgId: 2, comments: 9, thread: { size: 9 } },
      { msgId: 3, comments: 4, thread: { size: 4 } },
    ]);
    const most = await t.fetchComments(selectionId, { posts: 'most', most: 2 });
    expect(most.set.posts.map((p: CommentPostView) => p.msgId)).toEqual([2, 3]);
    const marked = await t.fetchComments(selectionId, { posts: 'marked', marked: [postId(`harbour${next}/1`), postId(`harbour${next}/3`)] });
    expect(marked.set.posts.map((p: CommentPostView) => p.msgId)).toEqual([3, 1]);
    expect(marked.set.settings).toMatchObject({ version: 1, choose: 'spread', share: null, posts: 'marked', marked: 2, most: null, perPost: 100, total: 5000 });
  });

  it('asks posts of older collections for their number first, and not at all after a further part of an album', async () => {
    const { selectionId, postId } = await selection([
      { msgId: 1, reactionsKnown: false, thread: { size: 3 } },
      { msgId: 2, comments: 2, thread: { size: 2 } },
      { msgId: 3 },
    ]);
    const before = t.fake.requests().length;
    const { set } = await t.fetchComments(selectionId);
    // The one with 3 comments stands before the one with 2, now that its number is known.
    expect(set.posts.map((p: CommentPostView) => [p.msgId, p.state])).toEqual([[1, 'read'], [2, 'read'], [3, 'no_number']]);
    expect(t.fake.requests().slice(before).filter((r) => r.msgId === 3)).toEqual([]);
    expect(postOf(set, postId(`harbour${next}/1`)).read).toBe(3);
  });

  it('counts the thread as it is now, and keeps the comments that arrive or go between two requests apart', async () => {
    const { selectionId, postId } = await selection([{ msgId: 9, comments: 150, thread: { size: 150 } }]);
    const channel = `harbour${next}`;
    let calls = 0;
    t.fake.beforeRequest((_n, request) => {
      if (request.msgId === 9 && ++calls === 2) {
        t.fake.remove(channel, 9, t.fake.threadIds(channel, 9)[10]!);
        t.fake.arrive(channel, 9, 5);
      }
    });
    const { set, setId } = await t.fetchComments(selectionId, { perPost: 200 });
    const comments = await allComments(setId, postId(`${channel}/9`));
    expect(new Set(comments.map((c) => c.msgId)).size).toBe(comments.length);
    // The 100 newest of the first page and the older ones, without the one that went: none twice, none lost.
    expect(comments).toHaveLength(149);
    expect(postOf(set, postId(`${channel}/9`)).total).toBe(154);
  });

  it('gives two comments for the same id under two posts of a channel', async () => {
    const { selectionId, postId } = await selection([
      { msgId: 7, comments: 3, thread: { size: 3 } },
      { msgId: 8, comments: 3, thread: { size: 3, group: 'second', sameIdsAs: 7 } },
    ]);
    const { setId } = await t.fetchComments(selectionId);
    const channel = `harbour${next}`;
    const [one, two] = [await allComments(setId, postId(`${channel}/7`)), await allComments(setId, postId(`${channel}/8`))];
    expect(one.map((c) => c.msgId)).toEqual(two.map((c) => c.msgId));
    expect(one).toHaveLength(3);
  });
});

describe('a post whose number changed since the walk', () => {
  it('is read up to the limit per post, not up to the number the walk stored, with one request for a page', async () => {
    const { selectionId } = await selection([
      { msgId: 1, comments: 5, thread: { size: 60 } },
      { msgId: 2, comments: 9, thread: { size: 4 } },
      { msgId: 3, comments: 2, thread: { size: 0 } },
    ]);
    const before = t.fake.requests().length;
    const { set } = await t.fetchComments(selectionId);
    expect(set.posts.map((p: CommentPostView) => [p.msgId, p.state, p.read, p.total])).toEqual([[2, 'read', 4, 4], [1, 'read', 60, 60], [3, 'none', 0, 0]]);
    // The channel, and one page for each post.
    expect(t.fake.requests().slice(before)).toHaveLength(4);
  });

  it('is partly read when the limit for the whole fetch cuts it, also below what the walk stored', async () => {
    const { selectionId } = await selection([{ msgId: 1, comments: 5, thread: { size: 60 } }]);
    const { set } = await t.fetchComments(selectionId, { total: 20 });
    expect(set.posts[0]).toMatchObject({ read: 20, total: 60, state: 'partly', why: 'total_limit' });
  });
});

describe('two fetches at once', () => {
  it('give the commenters of a collection the same numbers, each once', async () => {
    const people = Array.from({ length: 150 }, (_, who) => ({ sender: 'person' as const, who }));
    const { selectionId, collectionId, postId } = await selection([{ msgId: 1, comments: 150, thread: { comments: people, pageSize: () => 20 } }]);
    const [one, two] = await Promise.all([1, 2].map(() => t.fetchComments(selectionId, { perPost: 150 })));
    const db = await import('../../src/server/db.js');
    const numbers = db.getDb().prepare('SELECT number FROM commenters WHERE collection_id = ? ORDER BY number').all(collectionId).map((r) => r.number);
    expect(numbers).toEqual(Array.from({ length: 150 }, (_, i) => i + 1));
    const post = postId(`harbour${next}/1`);
    const comments = await allComments(one!.setId, post);
    expect(comments).toHaveLength(150);
    expect(await allComments(two!.setId, post)).toEqual(comments);
  });
});

describe('who wrote a comment', () => {
  it('is a commenter with a number that holds within a collection, or a marked sender', async () => {
    const { selectionId, postId } = await selection([
      {
        msgId: 1, comments: 7,
        thread: {
          comments: (['person', 'deleted', 'channel', 'bot', 'nobody', 'group', 'self'] as const).map((sender) => ({ sender, who: 0 })),
        },
      },
      { msgId: 2, comments: 2, thread: { comments: [{ sender: 'person', who: 0 }, { sender: 'deleted', who: 0 }] } },
    ]);
    const { setId } = await t.fetchComments(selectionId);
    const who = async (msgId: number) =>
      (await t.json('GET', `/api/comments/${setId}/posts/${postId(`harbour${next}/${msgId}`)}`)).body.comments.map((c: { who: unknown }) => c.who).reverse();
    const first = await who(1);
    expect(first.slice(0, 3).map((w: { kind: string }) => w.kind)).toEqual(['commenter', 'commenter', 'commenter']);
    expect(first.slice(3)).toEqual([{ kind: 'bot' }, { kind: 'admin' }, { kind: 'admin' }, { kind: 'channel' }]);
    expect(new Set(first.slice(0, 3).map((w: { number: number }) => w.number)).size).toBe(3);
    // The same account under another post has the same number.
    expect(await who(2)).toEqual([first[0], first[1]]);
  });

  it('shares nothing between two collections', async () => {
    const one = await selection([{ msgId: 1, comments: 2, thread: { comments: [{ who: 3 }, { who: 4 }] } }]);
    const two = await selection([{ msgId: 1, comments: 2, thread: { comments: [{ who: 3 }, { who: 4 }] } }]);
    await t.fetchComments(one.selectionId);
    await t.fetchComments(two.selectionId);
    const db = await import('../../src/server/db.js');
    const hashes = (collectionId: string) =>
      db.getDb().prepare('SELECT hex(hash) AS h FROM commenters WHERE collection_id = ?').all(collectionId).map((r) => r.h);
    expect(hashes(one.collectionId)).toHaveLength(2);
    expect(hashes(one.collectionId).filter((h) => hashes(two.collectionId).includes(h))).toEqual([]);
  });
});

describe('a post whose comments are not read', () => {
  const thread = (error: string) => ({ size: 3, error });

  it('says why, and the job goes on', async () => {
    const { selectionId, postId } = await selection(
      [
        { msgId: 1, comments: 8, thread: thread('MSG_ID_INVALID') },
        { msgId: 2, reactionsKnown: false, thread: thread('MSG_ID_INVALID') },
        { msgId: 3, comments: 6, thread: thread('CHANNEL_PRIVATE') },
        { msgId: 4, comments: 5, thread: thread('SOMETHING_NEW') },
        { msgId: 5, comments: 1, thread: { size: 1 } },
      ],
      [
        { username: `moved${next + 1}`, tgId: '5000', fakeTgId: '6000', posts: [{ msgId: 1, comments: 4, thread: { size: 4 } }] },
        { username: null, tgId: '7000', posts: [{ msgId: 1, comments: 2 }] },
      ],
    );
    const before = t.fake.requests().length;
    const { run, set } = await t.fetchComments(selectionId);
    expect(run.status).toBe('done');
    expect(set.status).toBe('finished');
    const at = (key: string) => postOf(set, postId(key)).state;
    expect([1, 2, 3, 4, 5].map((m) => at(`harbour${next}/${m}`))).toEqual(['closed', 'none', 'private', 'error', 'read']);
    expect([at(`moved${next}/1`), at('7000/1')]).toEqual(['channel_gone', 'channel_gone']);
    // A name that now belongs to another channel is found once and not read.
    const asked = t.fake.requests().slice(before);
    expect(asked.filter((r) => r.username === `moved${next}`)).toHaveLength(1);
    expect(asked.filter((r) => r.name === 'messages.GetReplies' && r.msgId === 1 && !r.username)).toHaveLength(1);
  });

  it.each([
    ['AUTH_KEY_UNREGISTERED', /login has ended/],
    ['FLOOD_WAIT_900', /slow down/],
    ['CONNECTION', /connection was lost/],
  ])('ends the job as failed with what was read, on %s', async (code, words) => {
    const { selectionId, postId } = await selection([
      { msgId: 1, comments: 250, thread: { size: 250 } },
      { msgId: 2, comments: 3, thread: { size: 3 } },
    ]);
    const channel = `harbour${next}`;
    // Find the channel, one page of the first post, then the error.
    const before = t.fake.requests().length;
    t.fake.failRequest(before + 3, code);
    const { run, set } = await t.fetchComments(selectionId, { perPost: 250 });
    expect(run.status).toBe('failed');
    expect(run.error).toMatch(words);
    // The page of the job says the same as the page of the set.
    const sent = t.fake.requests().length - before;
    expect(run.stats.comments).toEqual({ posts: 2, done: 0, read: 100, postsWithComments: 1, requests: sent });
    expect((await eventsOf(run.id)).filter((m) => m === `${sent} requests to Telegram`)).toHaveLength(1);
    expect(set.status).toBe('incomplete');
    expect(postOf(set, postId(`${channel}/1`))).toMatchObject({ read: 100, state: 'partly', why: 'stopped' });
    expect(postOf(set, postId(`${channel}/2`)).state).toBe('not_reached');
    const events = await import('../../src/server/db.js').then((db) => db.listEvents(run.id));
    const words_ = [run.error, ...events.map((e) => JSON.stringify(e))].join(' ');
    for (const who of t.fake.hidden()) for (const w of [who.name, who.username, who.id]) if (w) expect(words_).not.toContain(w);
  });

  it.each([
    ['AUTH_KEY_UNREGISTERED', 'failed', 'not_reached'],
    ['CHANNEL_PRIVATE', 'done', 'private'],
  ])('takes %s from the search for a channel as it takes it from reading', async (code, status, state) => {
    const { selectionId } = await selection([{ msgId: 1, comments: 3, thread: { size: 3 } }]);
    t.fake.failRequest(t.fake.requests().length + 1, code);
    const { run, set } = await t.fetchComments(selectionId);
    expect([run.status, set.posts[0].state]).toEqual([status, state]);
  });

  it('still names its posts and requests when it ends while asking for numbers', async () => {
    const { selectionId } = await selection([{ msgId: 1, reactionsKnown: false, thread: { size: 3 } }]);
    // Find the channel, then the number.
    t.fake.failRequest(t.fake.requests().length + 2, 'AUTH_KEY_UNREGISTERED');
    const { run } = await t.fetchComments(selectionId);
    expect(run.status).toBe('failed');
    expect(run.stats.comments).toEqual({ posts: 1, done: 0, read: 0, postsWithComments: 0, requests: 2 });
  });

  it('goes on after a channel whose name nobody holds any more, or a person holds now', async () => {
    const { selectionId, postId } = await selection(
      [{ msgId: 1, comments: 2, thread: { size: 2 } }],
      ['freed', 'taken'].map((name, i) => ({ username: `${name}${next + 1}`, tgId: `${8000 + i}`, posts: [{ msgId: 1, comments: 9 - i, thread: { size: 3 } }] })),
    );
    t.fake.freeName(`freed${next}`);
    t.fake.giveToPerson(`taken${next}`);
    const { run, set } = await t.fetchComments(selectionId);
    expect(run.status).toBe('done');
    const at = (key: string) => postOf(set, postId(key)).state;
    expect([`freed${next}/1`, `taken${next}/1`, `harbour${next}/1`].map(at)).toEqual(['channel_gone', 'channel_gone', 'read']);
  });

  it('reads a channel with a name of four letters like any other', async () => {
    const { selectionId, postId } = await selection([{ msgId: 1, comments: 1, thread: { size: 1 } }], [{ username: 'quay', tgId: '8100', posts: [{ msgId: 1, comments: 2, thread: { size: 2 } }] }]);
    const { set } = await t.fetchComments(selectionId);
    expect([postOf(set, postId('quay/1')).state, postOf(set, postId(`harbour${next}/1`)).state]).toEqual(['read', 'read']);
  });

  it('says closed, not without comments, when that happens after a page was read', async () => {
    const { selectionId } = await selection([{ msgId: 1, reactionsKnown: false, thread: { size: 250 } }]);
    // Find the channel, ask for the number, one page, then the error.
    t.fake.failRequest(t.fake.requests().length + 4, 'MSG_ID_INVALID');
    const { run, set } = await t.fetchComments(selectionId, { perPost: 250 });
    expect(run.status).toBe('done');
    expect(set.posts[0]).toMatchObject({ state: 'closed', read: 100, total: 250 });
  });

  it('waits out a short waiting time and reads on', async () => {
    const { selectionId } = await selection([{ msgId: 1, comments: 2, thread: { size: 2 } }]);
    const before = t.fake.requests().length;
    t.fake.failRequest(before + 2, 'FLOOD_WAIT_1');
    const { run, set } = await t.fetchComments(selectionId);
    expect(run.status).toBe('done');
    expect(set.posts[0].read).toBe(2);
    // Finding the channel, the block, and the block again after the wait.
    expect([run.stats.comments.requests, t.fake.requests().length - before]).toEqual([3, 3]);
  });

  it('keeps what was read when the job is cancelled', async () => {
    const { selectionId, postId } = await selection([
      { msgId: 1, comments: 300, thread: { size: 300 } },
      { msgId: 2, comments: 3, thread: { size: 3 } },
    ]);
    const channel = `harbour${next}`;
    let cancel: Promise<unknown> | undefined;
    let pages = 0;
    let runId = '';
    t.fake.beforeRequest(async (_n, request) => {
      if (request.msgId === 1 && runId && ++pages === 2 && request.offsetId) cancel = t.json('POST', `/api/runs/${runId}/cancel`);
      await cancel;
    });
    const before = t.fake.requests().length;
    const started = await t.json('POST', `/api/selections/${selectionId}/comments`, { perPost: 300 });
    runId = started.body.runId;
    const run = await t.ended(runId);
    expect(run.status).toBe('cancelled');
    expect(run.stats.comments.requests).toBe(t.fake.requests().length - before);
    expect(await eventsOf(runId)).toContain(`${run.stats.comments.requests} requests to Telegram`);
    const { body } = await t.json('GET', `/api/comments/${started.body.commentSetId}`);
    expect(body.set.status).toBe('incomplete');
    expect(postOf(body.set, postId(`${channel}/1`))).toMatchObject({ state: 'partly', why: 'stopped' });
    expect(postOf(body.set, postId(`${channel}/1`)).read).toBeGreaterThanOrEqual(100);
    expect(postOf(body.set, postId(`${channel}/2`)).state).toBe('not_reached');
  });
});

describe('what a fetch asks of Telegram', () => {
  it('is only finding a channel by its name and reading comments, whatever goes wrong', () => {
    const names = new Set(t.fake.requests().map((r) => r.name));
    expect([...names].sort()).toEqual(['contacts.ResolveUsername', 'messages.GetReplies']);
  });
});

describe('starting a fetch', () => {
  it.each([
    [{ posts: 'most' }, /How many posts/],
    [{ posts: 'marked', marked: [] }, /Mark at least one post/],
    [{ posts: 'marked', marked: [999999] }, /not one of this selection/],
    [{ perPost: 0 }, /at least 1/],
    [{ total: -1 }, /at least 1/],
    [{ perPost: 2.5 }, /is a whole number/],
    [{ total: null }, /is a whole number/],
    [{ posts: 'most', most: 'ten' }, /is a whole number/],
  ])('refuses %j', async (choice, words) => {
    const { selectionId } = await selection([{ msgId: 1, comments: 0 }]);
    const res = await t.json('POST', `/api/selections/${selectionId}/comments`, choice);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(words);
  });

  it('refuses a selection that is not there', async () => {
    expect((await t.json('POST', '/api/selections/sel_no/comments', {})).status).toBe(404);
  });

  it('refuses a selection that is still being made', async () => {
    const { selectionId, collectionId } = await selection([{ msgId: 1, comments: 0 }]);
    const db = await import('../../src/server/db.js');
    const beingMade = db.createSelection(collectionId);
    const res = await t.json('POST', `/api/selections/${beingMade}/comments`, {});
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('This selection is still being made. Fetch its comments when that is done.');
    expect((await t.json('GET', `/api/selections/${selectionId}/comments`)).body.sets).toEqual([]);
  });

  it('is refused without a Telegram login, with the words of “Run now”', async () => {
    const { selectionId } = await selection([{ msgId: 1, comments: 0 }]);
    const db = await import('../../src/server/db.js');
    db.setSetting('telegram.loggedIn', null);
    const res = await t.json('POST', `/api/selections/${selectionId}/comments`, {});
    db.setSetting('telegram.loggedIn', '1');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Telegram is not connected. Finish the setup wizard first.');
  });
});

describe('a selection where some posts have no answer from Jev', () => {
  it('has the comments of its kept posts fetched, listed, found by their reaction and deleted with it', async () => {
    const { selectionId, postId } = await selection([
      { msgId: 1, comments: 3, thread: { size: 3 } },
      { msgId: 2, comments: 2, thread: { size: 2 }, unanswered: true },
    ]);
    const db = await import('../../src/server/db.js');
    expect(db.selectionRecord(selectionId)!.status).toBe('incomplete');
    const kept = postId(`harbour${next}/1`);

    expect((await t.json('GET', `/api/selections/${selectionId}/comments/posts`)).body.posts.map((p: { postId: number }) => p.postId)).toEqual([kept]);
    const { run, set, setId } = await t.fetchComments(selectionId);
    expect(run.status).toBe('done');
    expect(set.posts.map((p: CommentPostView) => [p.postId, p.read])).toEqual([[kept, 3]]);
    expect((await t.json('GET', `/api/selections/${selectionId}/comments`)).body.sets.map((s: { id: string }) => s.id)).toEqual([setId]);
    expect((await t.json('GET', `/api/selections/${selectionId}/comments/read`)).body.posts.map((p: { setId: string }) => p.setId)).toEqual([setId]);

    const listed = (await t.json('GET', `/api/selections/${selectionId}/deletion`)).body;
    expect((await t.json('DELETE', `/api/selections/${selectionId}`, { token: listed.token })).status).toBe(200);
    expect((await t.json('GET', `/api/comments/${setId}`)).status).toBe(404);
  });
});
