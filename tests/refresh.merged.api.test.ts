import { describe, expect, it, vi } from 'vitest';
import { setWorld } from './fixtures/bubble.js';
import { app, asked, asks, call, db, llm, madeOf, messages, post, refresh, seen, walked, world } from './helpers/refreshApp.js';
import type { RefreshPreview } from '../src/shared/refresh.js';
import { appOf, noCheck } from './helpers/appOf.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerCollections } = await import('../src/server/api/collections.js');
  const { registerMerge } = await import('../src/server/combine/routes.js');
  const { registerDeletion } = await import('../src/server/api/deletion.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerQuestions(noCheck), registerCollections, registerMerge, registerDeletion, registerRefresh);
});

/** Refreshing a merged collection (#161): every part is walked again and merged again, also a deleted one. */

const OTHER = 'The fish market moves to the eastern pier next week, the harbour master said on Tuesday.';
const NEW = 'A second ferry starts in May, and the shipping line looks for sailors who know the route to the islands.';

async function merged() {
  const one = await walked();
  const next = world();
  next.posts.beta = [post(OTHER)];
  setWorld(next);
  const two = await walked(one.projectId);
  const res = await call<{ runId: string }>('POST', `/api/projects/${one.projectId}/merge`, {
    collections: [
      { id: one.collectionId, name: 'spring' },
      { id: two.collectionId, name: 'summer' },
    ],
  });
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  let run = db.getRun(res.body.runId)!;
  while (run.status === 'running') {
    await new Promise((r) => setTimeout(r, 25));
    run = db.getRun(res.body.runId)!;
  }
  expect(run.status, run.error ?? '').toBe('done');
  return { one, two, collectionId: run.collectionId! };
}

describe('refreshing a merged collection', () => {
  it('walks every part, merges them with the same names and makes its selection again', async () => {
    const m = await merged();
    const first = await call<{ runId: string; selectionId: string }>('POST', `/api/collections/${m.collectionId}/selections`, {});
    expect(first.status, JSON.stringify(first.body)).toBe(202);
    while (db.getRun(first.body.runId)!.status === 'running') await new Promise((r) => setTimeout(r, 25));
    const analysisId = await asked(first.body.selectionId);
    const before = await messages(analysisId);
    seen.readers = [];
    vi.mocked(llm.decide).mockClear();

    const view = await refresh(m.collectionId);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(view.steps.map((s) => s.kind)).toEqual(['walk', 'walk', 'merge', 'selection', 'question']);
    const collectionId = view.steps[2]!.result!.id;
    const { collection } = (await call<{ collection: { mergedOf: string[] } }>('GET', `/api/collections/${collectionId}`)).body;
    expect(collection.mergedOf).toEqual(['spring', 'summer']);
    expect(db.postsInReadingOrder(collectionId)).toHaveLength(db.postsInReadingOrder(m.collectionId).length);
    expect(llm.decide).not.toHaveBeenCalled();
    expect(seen.readers).toEqual([]);
    const after = await messages(madeOf(view, 'analysis'));
    expect(after.findings).toHaveLength(before.findings.length);
  });

  it('asks Jev once about a new post that the walks of several parts read', async () => {
    const m = await merged();
    const next = world();
    next.posts.beta = [post(OTHER)];
    next.posts.alpha!.push(post(NEW));
    setWorld(next);
    vi.mocked(llm.decide).mockClear();

    const view = await refresh(m.collectionId);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    const asked = vi.mocked(llm.decide).mock.calls.flatMap(([o]) => (o.state as { posts: { text: string }[] }).posts.map((p) => p.text));
    expect(asked).toEqual([NEW]);
    for (const { result } of view.steps.slice(0, 2)) {
      const { selections } = (await call<{ collection: { selections: { stages: { read: number; kept: number } }[] } }>('GET', `/api/collections/${result!.id}`)).body.collection;
      expect(selections[0]!.stages).toMatchObject({ read: 4, kept: 4 });
    }
  });

  it('walks a deleted part from what is stored, and says what is missing', async () => {
    const m = await merged();
    const { token } = (await app.inject({ method: 'GET', url: `/api/collections/${m.one.collectionId}/deletion` })).json<{ token: string }>();
    const gone = await app.inject({ method: 'DELETE', url: `/api/collections/${m.one.collectionId}`, payload: { token } });
    expect(gone.statusCode, gone.body).toBeLessThan(300);
    const { body } = await call<RefreshPreview>('POST', `/api/collections/${m.collectionId}/refresh/preview`, {});
    expect(body.missing).toEqual([expect.stringContaining('“\u2068spring\u2069”: its collection was deleted')]);

    const view = await refresh(m.collectionId);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(db.postsInReadingOrder(view.steps[2]!.result!.id)).toHaveLength(db.postsInReadingOrder(m.collectionId).length);
  });
});
