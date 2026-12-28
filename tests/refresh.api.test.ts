import { describe, expect, it, vi } from 'vitest';
import { setWorld, waitForRun } from './fixtures/bubble.js';
import { app, asked, asks, broken, call, db, HARBOUR, llm, madeOf, messages, newProject, post, refresh, seen, settled, textsOf, tg, walked, world } from './helpers/refreshApp.js';
import type { RefreshPreview } from '../src/shared/refresh.js';
import { appOf, noCheck } from './helpers/appOf.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerFindings } = await import('../src/server/questions/findingRoutes.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  const { registerMerge } = await import('../src/server/combine/routes.js');
  return appOf(registerProjects, registerStartRun, registerQuestions(noCheck), registerFindings, registerRefresh, registerMerge);
});

/** Refreshing a collection (#161), over the HTTP API with a fake Telegram and a fake model gateway. */

describe('refreshing a collection', () => {
  it('takes over every finding and asks neither Jev nor a reader when nothing changed', async () => {
    const first = await walked();
    const analysisId = await asked(first.selectionId);
    const before = await messages(analysisId);
    vi.mocked(llm.decide).mockClear();
    seen.readers = [];

    const view = await refresh(first.collectionId);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    const collectionId = madeOf(view, 'collection');
    expect(collectionId).not.toBe(first.collectionId);
    expect(textsOf(collectionId)).toBe(textsOf(first.collectionId));
    expect(llm.decide).not.toHaveBeenCalled();
    expect(seen.readers).toEqual([]);
    const after = await messages(madeOf(view, 'analysis'));
    expect(after.analysis).toMatchObject({ posts: before.analysis.posts, postsRead: before.analysis.postsRead });
    expect(after.findings.map((f) => [f.number, f.quote])).toEqual(before.findings.map((f) => [f.number, f.quote]));
    const line = (await call<{ of: { id: string } }>('GET', `/api/collections/${collectionId}/line`)).body;
    expect(line.of.id).toBe(first.collectionId);
  });

  it('asks a reader about the one new post alone', async () => {
    const first = await walked();
    await asked(first.selectionId);
    seen.readers = [];
    const next = world();
    const NEW = 'A second ferry starts running between the harbour and the island on the first of May.';
    next.posts.beta!.push(post(NEW));
    setWorld(next);

    const view = await refresh(first.collectionId);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(seen.readers).toEqual([[NEW]]);
  });

  it('reads an edited post again and takes over nothing of it', async () => {
    const first = await walked();
    await asked(first.selectionId);
    seen.readers = [];
    const next = world();
    const EDITED = `${HARBOUR} Edited: it is now to open in summer.`;
    next.posts.alpha![0] = post(EDITED);
    setWorld(next);

    const view = await refresh(first.collectionId);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(seen.readers).toEqual([[EDITED]]);
  });

  it('keeps what is excluded excluded', async () => {
    const first = await walked();
    const analysisId = await asked(first.selectionId);
    const excluded = await call('POST', `/api/analyses/${analysisId}/findings/exclude`, { numbers: [1], reason: 'not this one' });
    expect(excluded.status, JSON.stringify(excluded.body)).toBe(200);
    const view = await refresh(first.collectionId);
    const after = await messages(madeOf(view, 'analysis'));
    expect(after.findings.map((f) => Boolean(f.excluded))).toEqual([true, false, false]);
  });

  it('reads the same channels without asking for similar ones', async () => {
    const first = await walked();
    vi.mocked(tg.similarChannels).mockClear();
    vi.mocked(tg.fetchPosts).mockClear();
    const next = world();
    next.similar = { alpha: [], beta: [] };
    setWorld(next);

    const view = await refresh(first.collectionId, { channels: 'same' });

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(tg.similarChannels).not.toHaveBeenCalled();
    expect(vi.mocked(tg.fetchPosts).mock.calls.map(([c]) => (c as { username: string }).username).sort()).toEqual(['alpha', 'beta']);
    expect(db.listChannels(madeOf(view, 'collection')).map((c) => [c.username, c.depth])).toEqual([
      ['alpha', 0],
      ['beta', 1],
    ]);
  });

  it('is not changed by what was changed in the project since', async () => {
    const first = await walked();
    const walkCalls = () => ({
      posts: vi.mocked(tg.fetchPosts).mock.calls.map(([c, o]) => [(c as { username: string }).username, (o as { limit: number }).limit]),
      similar: vi.mocked(tg.similarChannels).mock.calls.map(([c, l]) => [(c as { username: string }).username, l]),
    });
    await app.inject({
      method: 'PATCH',
      url: `/api/projects/${first.projectId}`,
      payload: {
        settings: { depth: 0, lookbackHours: 1, postsPerChannel: 1, maxChannelsTotal: 1, maxSimilarPerChannel: 1, language: 'ru' },
        brief: { description: 'x', answers: [], keywords: [], topicStatement: 'something else', coverage: ['other'], sections: [], sourceNote: '', filterRules: ['no harbours'] },
        seeds: [{ tgId: '2', username: 'beta', title: 'Beta', participants: 1 }],
      },
    });
    vi.mocked(tg.fetchPosts).mockClear();
    vi.mocked(tg.similarChannels).mockClear();
    vi.mocked(llm.decide).mockClear();

    const view = await refresh(first.collectionId);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(walkCalls()).toEqual({ posts: [['alpha', 100], ['beta', 100]], similar: [['alpha', 5]] });
    expect(llm.decide).not.toHaveBeenCalled();
  });

  it('stops at a failed step, and going on pays for nothing twice', async () => {
    const first = await walked();
    await asked(first.selectionId);
    seen.readers = [];
    const next = world();
    next.posts.beta!.push(post('A third crane was set up on the quay this week to unload the grain ships.'));
    setWorld(next);
    broken.at = 'reconciler';

    const stopped = await refresh(first.collectionId);
    expect(stopped.state).toBe('stopped');
    expect(stopped.steps.at(-1)).toMatchObject({ kind: 'question', state: 'failed' });
    expect(seen.readers).toHaveLength(1);

    broken.at = null;
    vi.mocked(llm.decide).mockClear();
    const res = await call('POST', `/api/refreshes/${stopped.id}/go-on`);
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    const view = await settled(stopped.id);
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(seen.readers).toHaveLength(1);
    expect(llm.decide).not.toHaveBeenCalled();
  });

  it('names the price of each step before the start', async () => {
    const first = await walked();
    await asked(first.selectionId);
    const { body, status } = await call<RefreshPreview>('POST', `/api/collections/${first.collectionId}/refresh/preview`, {});
    expect(status, JSON.stringify(body)).toBe(200);
    expect(body.lines.map((l) => l.kind)).toEqual(['walk', 'question']);
    expect(body.total.most).toBeGreaterThan(0);
    expect(body.assumed).toEqual([]);
  });

  const alpha = { tgId: '1', username: 'alpha', title: 'Alpha', participants: 1 };
  const beta = { tgId: '2', username: 'beta', title: 'Beta', participants: 1 };
  const gamma = { tgId: '3', username: 'gamma', title: 'Gamma', participants: 1 };
  const setSeeds = async (projectId: string, seeds: object[]) =>
    expect((await app.inject({ method: 'PATCH', url: `/api/projects/${projectId}`, payload: { seeds } })).statusCode).toBe(200);
  const otherSeeds = async (collectionId: string) =>
    (await call<RefreshPreview>('POST', `/api/collections/${collectionId}/refresh/preview`, {})).body.otherSeeds;

  it('says before the start where it starts from other seed channels than the project’s of today (#172)', async () => {
    const project = await newProject();
    await setSeeds(project.id, [alpha, beta]);
    const { collectionId } = await walked(project.id);

    // The same channels in another order, one of them renamed since.
    await setSeeds(project.id, [{ ...beta, username: 'beta_news', title: 'Beta News' }, alpha]);
    expect(await otherSeeds(collectionId)).toBeUndefined();

    await setSeeds(project.id, [beta]);
    expect(await otherSeeds(collectionId)).toEqual({ began: 2, today: 1, notToday: 1 });
    await setSeeds(project.id, [beta, gamma]);
    expect(await otherSeeds(collectionId)).toEqual({ began: 2, today: 2, notToday: 1 });
    // All of then are still there, and one has come.
    await setSeeds(project.id, [alpha, beta, gamma]);
    expect(await otherSeeds(collectionId)).toEqual({ began: 2, today: 3, notToday: 0 });
  });

  it('counts the seed channels of all walks of a merged collection', async () => {
    const one = await walked();
    await setSeeds(one.projectId, [beta]);
    const two = await walked(one.projectId);
    const merge = await call<{ runId: string }>('POST', `/api/projects/${one.projectId}/merge`, { collections: [{ id: one.collectionId, name: 'near' }, { id: two.collectionId, name: 'far' }] });
    const run = await waitForRun(db, merge.body.runId);
    expect(run.status, run.error ?? '').toBe('done');

    expect(await otherSeeds(run.collectionId!)).toEqual({ began: 2, today: 1, notToday: 1 });
  });
});
