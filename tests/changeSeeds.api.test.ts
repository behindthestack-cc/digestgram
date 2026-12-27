import { describe, expect, it, vi } from 'vitest';
import { setWorld } from './fixtures/bubble.js';
import { asks, broken, call, db, newProject, refresh, tg, walked, world } from './helpers/refreshApp.js';
import { waitForRun } from './fixtures/bubble.js';
import { getDb } from '../src/server/sqlite.js';
import type { CollectionDetail, ProjectCollections } from '../src/shared/collections.js';
import type { Project } from '../src/shared/types.js';
import { appOf } from './helpers/appOf.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerCollections } = await import('../src/server/api/collections.js');
  const { registerMerge } = await import('../src/server/combine/routes.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerCollections, registerMerge, registerRefresh);
});

/** Changing the seed channels of a project (#165): what it changes, and what it leaves. */

const GAMMA = { tgId: '3', username: 'gamma', title: 'Gamma', participants: 10 };
const ALPHA = { tgId: '1', username: 'alpha', title: 'Alpha', participants: 50_000 };

/** The world with a third channel on a side of its own. */
function twoSides() {
  const next = world();
  next.channels.gamma = { ...next.channels.alpha!, tgId: '3', username: 'gamma', title: 'Gamma', entity: { id: '3' } };
  next.similar.gamma = [];
  next.posts.gamma = [{ text: 'Across the water the mayor says the new quay will take the boats of both towns.', views: 10, comments: 0 }];
  setWorld(next);
}

const patch = (id: string, payload: object) =>
  call<{ project: Project }>('PATCH' as 'POST', `/api/projects/${id}`, payload);
const seedsOf = async (collectionId: string) => (await call<{ collection: CollectionDetail }>('GET', `/api/collections/${collectionId}`)).body.collection.seeds?.map((s) => s.username);
const asked = () => vi.mocked(tg.resolveChannel).mock.calls.map(([name]) => name);

async function merge(projectId: string, ids: [string, string]) {
  const res = await call<{ runId: string }>('POST', `/api/projects/${projectId}/merge`, { collections: [{ id: ids[0], name: 'near' }, { id: ids[1], name: 'far' }] });
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return (await waitForRun(db, res.body.runId)).collectionId!;
}

describe('changing the seed channels', () => {
  it('starts the next collection from the new ones, and leaves what is there and its refresh', async () => {
    twoSides();
    const near = await walked();
    const before = (await call('GET', `/api/collections/${near.collectionId}`)).body;

    expect((await patch(near.projectId, { seeds: [GAMMA] })).status).toBe(200);
    const far = await walked(near.projectId);

    expect(await seedsOf(far.collectionId)).toEqual(['gamma']);
    expect((await call('GET', `/api/collections/${near.collectionId}`)).body).toEqual(before);

    vi.mocked(tg.resolveChannel).mockClear();
    const view = await refresh(near.collectionId);
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(asked()).not.toContain('gamma');

    const both = await merge(near.projectId, [near.collectionId, far.collectionId]);
    expect(await seedsOf(both)).toEqual(['alpha', 'gamma']);
    await patch(near.projectId, { seeds: [{ ...GAMMA }] });
    vi.mocked(tg.resolveChannel).mockClear();
    const again = await refresh(both);
    expect(again.state, JSON.stringify(again.steps)).toBe('done');
    // Each part is walked from its own channels.
    expect(new Set(asked())).toEqual(new Set(['alpha', 'gamma']));
    const listed = (await call<ProjectCollections>('GET', `/api/projects/${near.projectId}/collections`)).body;
    expect(listed.collections.every((c) => c.seeds!.length > 0)).toBe(true);
  });

  it('shows no seed channels of a merged collection where those of one part aren’t recorded', async () => {
    twoSides();
    const near = await walked();
    await patch(near.projectId, { seeds: [GAMMA] });
    const far = await walked(near.projectId);
    // As an older version left it.
    getDb().prepare(`UPDATE collections SET snapshot = json_set(snapshot, '$.seeds', json('{"origin":"unknown"}')) WHERE id = ?`).run(near.collectionId);
    expect(await seedsOf(near.collectionId)).toBeUndefined();
    expect(await seedsOf(await merge(near.projectId, [near.collectionId, far.collectionId]))).toBeUndefined();
  });

  it('leaves a run that is under way with the channels it started with', async () => {
    twoSides();
    const { id } = await newProject();
    let changed: number | undefined;
    broken.during = async (what) => {
      if (what === 'jev' && changed === undefined) changed = (await patch(id, { seeds: [GAMMA] })).status;
    };
    const run = await walked(id);
    broken.during = null;
    expect(changed).toBe(200);
    expect(await seedsOf(run.collectionId)).toEqual(['alpha']);
  });

  it('refuses no channel and a channel that isn’t one, and keeps what was stored', async () => {
    const { id } = await newProject();
    for (const seeds of [[], [{ username: 'gamma' }]]) {
      expect((await patch(id, { seeds })).status).toBe(400);
    }
    const stored = (await call<{ project: Project }>('GET', `/api/projects/${id}`)).body.project;
    expect(stored.seeds).toEqual([ALPHA]);
  });

  it('stores no field a seed channel doesn’t have', async () => {
    const { id } = await newProject();
    const res = await patch(id, { seeds: [{ ...GAMMA, access: 'all' }] });
    expect(res.body.project.seeds).toEqual([GAMMA]);
  });
});
