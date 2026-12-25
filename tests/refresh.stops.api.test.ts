import { describe, expect, it, vi } from 'vitest';
import { setWorld } from './fixtures/bubble.js';
import { app, asked, broken, call, db, llm, madeOf, post, refresh, seen, settled, tg, walked, world } from './helpers/refreshApp.js';
import type { RefreshPreview, RefreshView } from '../src/shared/refresh.js';

/** A failure, a cancel and a stopped server in each kind of step, then going on (#161). */

const NEW = 'A third crane was set up on the quay this week to unload the grain ships.';

/** A walk, a selection of the walk's one, a question and a digest of it, to be refreshed. */
async function investigation() {
  const first = await walked();
  const started = await call<{ runId: string; selectionId: string }>('POST', `/api/selections/${first.selectionId}/selections`, {
    criteria: { coverage: ['the quay', 'the gate'] },
    name: 'With the gate',
  });
  expect(started.status, JSON.stringify(started.body)).toBe(202);
  await ended(started.body.runId);
  await asked(started.body.selectionId);
  const digest = await call<{ runId: string }>('POST', `/api/selections/${started.body.selectionId}/digests`, {});
  expect(digest.status, JSON.stringify(digest.body)).toBe(202);
  await ended(digest.body.runId);
  // One post is new and one is gone, so that every step has something to ask and costs no more than before.
  const next = world();
  next.posts.beta = [post(NEW)];
  setWorld(next);
  seen.readers = [];
  seen.digestReaders = [];
  vi.mocked(llm.decide).mockClear();
  return first;
}

async function ended(runId: string) {
  for (let i = 0; i < 400; i++) {
    const run = db.getRun(runId)!;
    if (run.status !== 'running') return expect(run.status, run.error ?? '').toBe('done');
    await new Promise((r) => setTimeout(r, 25));
  }
}

/** The texts Jev was asked about. */
const jevTexts = () => vi.mocked(llm.decide).mock.calls.flatMap(([o]) => (o as unknown as { state: { posts: { text: string }[] } }).state.posts.map((p) => p.text));

const goOn = async (view: RefreshView, body: object = {}) => {
  const res = await call('POST', `/api/refreshes/${view.id}/go-on`, body);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return settled(view.id);
};

const failedAt = (view: RefreshView) => view.steps.find((s) => s.state !== 'done')!;

describe('a refresh that stops', () => {
  it('runs every step: walk, selection, question and digest', async () => {
    const first = await investigation();
    const view = await refresh(first.collectionId);
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(view.steps.map((s) => s.kind)).toEqual(['walk', 'selection', 'selection', 'question', 'digest']);
    // The walk asks about the new post, and the selection with other criteria too.
    expect(jevTexts()).toEqual([NEW, NEW]);
    expect(seen.readers).toEqual([[NEW]]);
  });

  it.each([
    ['walk', 'jev'],
    ['selection', 'jev'],
    ['question', 'reader'],
    ['question', 'reconciler'],
    ['digest', 'digest-reader'],
  ] as const)('a cancel in the %s step, at the %s, and going on asks nothing twice', async (kind, at) => {
    const first = await investigation();
    let id = '';
    let jev = 0;
    broken.during = async (what) => {
      // The second request to Jev is the selection's.
      if (what !== at || (at === 'jev' && ++jev !== (kind === 'walk' ? 1 : 2))) return;
      id ||= (await call<{ refreshes: { id: string }[] }>('GET', `/api/collections/${first.collectionId}/line`)).body.refreshes[0]!.id;
      broken.during = null;
      await call('POST', `/api/refreshes/${id}/cancel`);
    };
    const stopped = await refresh(first.collectionId);
    expect(stopped.state, JSON.stringify(stopped.steps)).toBe('stopped');
    expect(failedAt(stopped)).toMatchObject({ kind, state: 'cancelled' });

    if (kind === 'walk') {
      expect((await call('POST', `/api/refreshes/${stopped.id}/go-on`)).status).toBe(409);
    }
    const view = await goOn(stopped, kind === 'walk' ? { walk: 'again' } : {});
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(jevTexts()).toEqual([NEW, NEW]);
    expect(seen.readers).toEqual([[NEW]]);
  });

  it.each([
    ['selection', 'jev'],
    ['question', 'reader'],
    ['digest', 'writer'],
  ] as const)('a failure in the %s step is said, and going on finishes', async (kind, at) => {
    const first = await investigation();
    let jev = 0;
    broken.during = (what) => {
      if (what !== at || (at === 'jev' && ++jev < 2)) return;
      broken.at = at;
    };
    const stopped = await refresh(first.collectionId);
    expect(stopped.state, JSON.stringify(stopped.steps)).toBe('stopped');
    expect(failedAt(stopped)).toMatchObject({ kind, state: 'failed' });
    expect(failedAt(stopped).error).toBeTruthy();

    broken.at = null;
    broken.during = null;
    const read = seen.digestReaders.length;
    const view = await goOn(stopped);
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    // What the digest's readers said isn't asked for again.
    if (kind === 'digest') expect(seen.digestReaders).toHaveLength(read);
  });

  it('goes on with the incomplete collection of a walk that broke off', async () => {
    const first = await investigation();
    vi.mocked(tg.resolveChannel).mockRejectedValueOnce(new Error('Telegram is away'));
    const stopped = await refresh(first.collectionId);
    expect(failedAt(stopped)).toMatchObject({ kind: 'walk', state: 'failed' });
    const view = await goOn(stopped, { walk: 'incomplete' });
    expect(view.steps[0]).toMatchObject({ state: 'done' });
    expect(view.state).not.toBe('running');
  });

  it('waits and asks where a step would cost more than was shown, and where the price is unknown', async () => {
    const first = await walked();
    await asked(first.selectionId);
    const many = world();
    const cargo = ['timber', 'salt', 'grain', 'coal', 'wool', 'stone', 'fish', 'iron'];
    const from = ['Northern', 'Southern', 'Eastern', 'Western', 'Island'];
    many.posts.beta!.push(...from.flatMap((where) => cargo.map((what) => post(`${where} traders unloaded ${what} today; the ${where} ${what} ${what}-${where} office counted it.`))));
    setWorld(many);
    seen.readers = [];

    const view = await refresh(first.collectionId);

    expect(view.state, JSON.stringify(view.steps)).toBe('asking');
    const asking = failedAt(view);
    expect(asking.price!.nowHighUsd!).toBeGreaterThan(asking.price!.shownUsd!);
    expect(seen.readers).toEqual([]);
    const done = await goOn(view);
    expect(done.state, JSON.stringify(done.steps)).toBe('done');
    expect(seen.readers.flat().length).toBeGreaterThan(30);
  });

  it('refuses a collection that is not there', async () => {
    expect((await call<RefreshPreview>('POST', '/api/collections/col_none/refresh/preview', {})).status).toBe(404);
    expect(app).toBeDefined();
  });
  // Last: it closes the database that the tests before it use.
  it('after a restart of the server starts nothing by itself, says where it stopped and goes on', async () => {
    const first = await investigation();
    let release = () => {};
    broken.during = (what) => (what === 'reader' ? new Promise<void>((r) => (release = r)) : undefined);
    const started = await call<{ refreshId: string }>('POST', `/api/collections/${first.collectionId}/refresh`, {});
    while (seen.readers.length === 0) await new Promise((r) => setTimeout(r, 20));
    expect((await call('POST', `/api/collections/${first.collectionId}/refresh`, {})).status).toBe(409);

    // The server as it starts again: the same database, nothing in memory.
    db.getDb().close();
    vi.resetModules();
    const again = (await import('../src/server/api.js')).buildApp();
    (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
    (await import('../src/server/pipeline/runLedger.js')).failInterruptedRuns();
    const view = (await again.inject({ method: 'GET', url: `/api/refreshes/${started.body.refreshId}` })).json<RefreshView>();
    expect(view.state).toBe('stopped');
    expect(failedAt(view)).toMatchObject({ kind: 'question', state: 'failed', error: expect.stringContaining('server stopped') });
    const reopened = await import('../src/server/db.js');
    expect(reopened.postsInReadingOrder(madeOf(view, 'collection'))).toHaveLength(3);
    release();
    await again.close();
  });
});
