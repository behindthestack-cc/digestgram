import { describe, expect, it, vi } from 'vitest';
import { asked, asks, broken, call, db, llm, madeOf, restart, seen, settled, walked } from './helpers/refreshApp.js';
import { investigation, jevTexts, NEW } from './helpers/refreshInvestigation.js';
import type { RefreshView } from '../src/shared/refresh.js';
import { noCheck } from './helpers/appOf.js';

asks(async () => {
  // After the imports of a restart, so that the app's own hooks are of the restarted server too.
  const { appOf } = await import('./helpers/appOf.js');
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  const { registerAnalyses } = await import('../src/server/analyses/routes.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerComments } = await import('../src/server/comments/routes.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerNewSelection, registerAnalyses, registerQuestions(noCheck), registerComments, registerRefresh);
});

/** A server that stops in each kind of step, then starts again and is told to go on (#161). */

/** Comments are answered, or not at all while the server is about to stop. */
const comments = { hang: false, blocks: 0 };
vi.mock('../src/server/comments/mtproto.js', () => ({
  mtprotoComments: () => ({
    findChannel: async (username: string) => ({ tgId: username === 'alpha' ? '1' : '2' }),
    readBlock: async (_channel: unknown, _postId: number, { limit }: { limit: number }) => {
      comments.blocks++;
      if (comments.hang) await new Promise(() => {});
      const comment = { msgId: 900, date: 1_790_000_000, text: 'A good day for the harbour.', reactions: 0, replyTo: null, place: 1, sender: { kind: 'admin' as const } };
      return { count: 1, comments: limit ? [comment] : [], offsetRank: 0, length: 1, lastId: 900, older: false };
    },
  }),
}));

/** Starts a refresh and stops the server while `hung` says a request is on its way. */
async function stopIn(collectionId: string, hung: () => boolean, choice: object = {}) {
  const started = await call<{ refreshId: string }>('POST', `/api/collections/${collectionId}/refresh`, choice);
  expect(started.status, JSON.stringify(started.body)).toBe(202);
  for (let i = 0; !hung(); i++) {
    expect(i, 'the step was never reached').toBeLessThan(500);
    await new Promise((r) => setTimeout(r, 20));
  }
  // One refresh of a collection at a time.
  expect((await call('POST', `/api/collections/${collectionId}/refresh`, {})).status).toBe(409);
  seen.readers = [];
  vi.mocked(llm.decide).mockClear();
  await restart();
  return (await call<RefreshView>('GET', `/api/refreshes/${started.body.refreshId}`)).body;
}

const failedAt = (view: RefreshView) => view.steps.find((s) => s.state !== 'done')!;

describe('a refresh whose server stopped', () => {
  // The request that was on its way got no answer and is made again; nothing that was answered is.
  it.each([
    { kind: 'walk', at: 'jev', nth: 1, jev: [NEW, NEW], readers: [[NEW]] },
    { kind: 'selection', at: 'jev', nth: 2, jev: [NEW], readers: [[NEW]] },
    { kind: 'question', at: 'reader', nth: 1, jev: [], readers: [[NEW]] },
    { kind: 'digest', at: 'digest-reader', nth: 1, jev: [], readers: [] },
  ])('in the $kind step starts nothing by itself, says where it stopped and goes on', async ({ kind, at, nth, jev, readers }) => {
    const first = await investigation();
    let count = 0;
    let hung = false;
    broken.during = (what) => {
      if (what !== at || ++count !== nth) return;
      hung = true;
      return new Promise<void>(() => {});
    };
    const stopped = await stopIn(first.collectionId, () => hung);
    broken.during = null;

    expect(stopped.state, JSON.stringify(stopped.steps)).toBe('stopped');
    expect(failedAt(stopped)).toMatchObject({ kind, state: 'failed', error: expect.stringContaining('server stopped') });
    // What was there stays, and nothing was asked since.
    if (kind !== 'walk') expect(db.postsInReadingOrder(madeOf(stopped, 'collection'))).toHaveLength(3);
    expect(jevTexts()).toEqual([]);
    expect(seen.readers).toEqual([]);

    const res = await call('POST', `/api/refreshes/${stopped.id}/go-on`, kind === 'walk' ? { walk: 'again' } : {});
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    const view = await settled(stopped.id);
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(jevTexts()).toEqual(jev);
    expect(seen.readers).toEqual(readers);
  });

  it('in the comments step says so and fetches again when told to go on', async () => {
    const first = await walked();
    await asked(first.selectionId);
    const fetched = await call<{ runId: string }>('POST', `/api/selections/${first.selectionId}/comments`, {});
    expect(fetched.status, JSON.stringify(fetched.body)).toBe(202);
    while (db.getRun(fetched.body.runId)!.status === 'running') await new Promise((r) => setTimeout(r, 25));
    comments.blocks = 0;
    comments.hang = true;

    const stopped = await stopIn(first.collectionId, () => comments.blocks > 0, { comments: [first.selectionId] });
    comments.hang = false;
    expect(stopped.state, JSON.stringify(stopped.steps)).toBe('stopped');
    expect(failedAt(stopped)).toMatchObject({ kind: 'comments', state: 'failed' });
    await call('POST', `/api/refreshes/${stopped.id}/go-on`);
    const view = await settled(stopped.id);
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
  });

  it('in a walk of the same channels goes on with what was read', async () => {
    const first = await investigation();
    let hung = false;
    broken.during = (what) => {
      if (what !== 'jev') return;
      hung = true;
      return new Promise<void>(() => {});
    };
    const stopped = await stopIn(first.collectionId, () => hung, { channels: 'same' });
    broken.during = null;
    const res = await call('POST', `/api/refreshes/${stopped.id}/go-on`, { walk: 'incomplete' });
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    const view = await settled(stopped.id);
    expect(view.steps[0]).toMatchObject({ state: 'done' });
    expect(view.state).not.toBe('running');
  });
});
