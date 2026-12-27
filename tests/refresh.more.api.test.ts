import { describe, expect, it, vi } from 'vitest';
import { setWorld } from './fixtures/bubble.js';
import { asked, asks, broken, call, db, madeOf, messages, refresh, seen, settled, tg, walked, world } from './helpers/refreshApp.js';
import type { RefreshPreview } from '../src/shared/refresh.js';
import { appOf, noCheck } from './helpers/appOf.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerCollections } = await import('../src/server/api/collections.js');
  const { registerComments } = await import('../src/server/comments/routes.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerQuestions(noCheck), registerCollections, registerComments, registerRefresh);
});

/** Comments, the window since the old one was read, and a post that Telegram no longer returns (#161). */

const fetches = { blocks: 0, fail: false, during: null as (() => Promise<void>) | null };
vi.mock('../src/server/comments/mtproto.js', () => ({
  mtprotoComments: () => ({
    findChannel: async (username: string) => ({ tgId: username === 'alpha' ? '1' : '2' }),
    readBlock: async (_channel: unknown, _postId: number, { limit }: { limit: number }) => {
      fetches.blocks++;
      await fetches.during?.();
      if (fetches.fail) {
        const { CommentsError } = await import('../src/server/comments/port.js');
        throw new CommentsError('login');
      }
      const comment = { msgId: 900, date: 1_790_000_000, text: 'A good day for the harbour.', reactions: 0, replyTo: null, place: 1, sender: { kind: 'admin' as const } };
      return { count: 1, comments: limit ? [comment] : [], offsetRank: 0, length: 1, lastId: 900, older: false };
    },
  }),
}));

async function ended(runId: string) {
  while (db.getRun(runId)!.status === 'running') await new Promise((r) => setTimeout(r, 25));
  return db.getRun(runId)!;
}

describe('refreshing', () => {
  it('fetches comments anew only where that was ticked, and goes on after a failed fetch', async () => {
    const first = await walked();
    const started = await call<{ runId: string }>('POST', `/api/selections/${first.selectionId}/comments`, {});
    expect(started.status, JSON.stringify(started.body)).toBe(202);
    await ended(started.body.runId);

    const off = await refresh(first.collectionId);
    expect(off.steps.map((s) => s.kind)).not.toContain('comments');

    const preview = await call<RefreshPreview>('POST', `/api/collections/${first.collectionId}/refresh/preview`, {});
    expect(preview.body.selections[0]!.comments).not.toBeNull();

    fetches.fail = true;
    const stopped = await refresh(first.collectionId, { comments: [first.selectionId] });
    expect(stopped.state, JSON.stringify(stopped.steps)).toBe('stopped');
    expect(stopped.steps.at(-1)).toMatchObject({ kind: 'comments', state: 'failed' });
    fetches.fail = false;
    await call('POST', `/api/refreshes/${stopped.id}/go-on`);
    const view = await settled(stopped.id);
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(view.steps.at(-1)!.result).toMatchObject({ kind: 'commentSet' });
  });

  it('can be cancelled while comments are fetched, and goes on', async () => {
    const first = await walked();
    const started = await call<{ runId: string }>('POST', `/api/selections/${first.selectionId}/comments`, {});
    await ended(started.body.runId);
    fetches.during = async () => {
      fetches.during = null;
      const line = await call<{ refreshes: { id: string }[] }>('GET', `/api/collections/${first.collectionId}/line`);
      await call('POST', `/api/refreshes/${line.body.refreshes[0]!.id}/cancel`);
    };
    const stopped = await refresh(first.collectionId, { comments: [first.selectionId] });
    expect(stopped.state, JSON.stringify(stopped.steps)).toBe('stopped');
    expect(stopped.steps.at(-1)).toMatchObject({ kind: 'comments', state: 'cancelled' });
    await call('POST', `/api/refreshes/${stopped.id}/go-on`);
    const view = await settled(stopped.id);
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
  });

  it('fetches the comments of the posts you marked, by their number in the channel, or says that none is there', async () => {
    const first = await walked();
    const { id, msgId } = db.listPosts(first.selectionId, { stage: 'jev' }).find((p) => p.channelTgId === '2')!;
    const started = await call<{ runId: string }>('POST', `/api/selections/${first.selectionId}/comments`, { posts: 'marked', marked: [id] });
    expect(started.status, JSON.stringify(started.body)).toBe(202);
    await ended(started.body.runId);

    const view = await refresh(first.collectionId, { comments: [first.selectionId] });
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    const read = db.getDb().prepare('SELECT p.channel_tg_id AS channel, p.msg_id AS msgId FROM comment_posts c JOIN collection_posts p ON p.id = c.post_id WHERE c.set_id = ?').all(madeOf(view, 'commentSet'));
    expect(read).toEqual([{ channel: '2', msgId }]);

    const gone = world();
    gone.posts.beta = [];
    setWorld(gone);
    const none = await refresh(first.collectionId, { comments: [first.selectionId] });
    expect(none.steps.at(-1)).toMatchObject({ kind: 'comments', state: 'done', result: null, notes: ['None of the posts you marked is in the new selection, so there are no comments to fetch.'] });
  });

  it('reads from the start of the old reading where that was chosen, so that no post falls between', async () => {
    const first = await walked();
    const { createdAt } = (await call<{ collection: { createdAt: string } }>('GET', `/api/collections/${first.collectionId}`)).body.collection;
    vi.mocked(tg.fetchPosts).mockClear();
    await refresh(first.collectionId, { window: 'since' });
    const since = (vi.mocked(tg.fetchPosts).mock.calls[0]![1] as { sinceUnix: number }).sinceUnix;
    expect(since).toBe(Math.floor(Date.parse(createdAt) / 1000));
  });

  it('leaves out a post that Telegram no longer returns, with its findings', async () => {
    const first = await walked();
    await asked(first.selectionId);
    seen.readers = [];
    const next = world();
    next.posts.alpha!.pop();
    setWorld(next);
    const view = await refresh(first.collectionId, { channels: 'same' });
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(db.postsInReadingOrder(madeOf(view, 'collection'))).toHaveLength(2);
    const after = await messages(madeOf(view, 'analysis'));
    expect(after.findings).toHaveLength(2);
    expect(after.analysis).toMatchObject({ posts: 2, postsRead: 2 });
    expect(seen.readers).toEqual([]);
    expect(broken.at).toBeNull();
  });
});
