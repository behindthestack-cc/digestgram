import { beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { defaultWorld, loadPipeline, setWorld, waitForRun, type Pipeline } from './fixtures/bubble.js';
import type { Deletion } from '../src/shared/deletion.js';
import type { CollectionDetail, ProjectCollections, SelectionDetail } from '../src/shared/collections.js';
import type { RunSummary } from '../src/shared/types.js';
import { appOf } from './helpers/appOf.js';

/** What is left to see after a deletion, and after renaming (#90). */

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let app: FastifyInstance;

beforeAll(async () => {
  ({ db, startRun } = await loadPipeline());
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerRuns } = await import('../src/server/api/runs.js');
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  const { registerAnalyses } = await import('../src/server/analyses/routes.js');
  const { registerDigests } = await import('../src/server/analyses/digestRoutes.js');
  const { registerCollections } = await import('../src/server/api/collections.js');
  const { registerSelections } = await import('../src/server/selections/routes.js');
  const { registerDeletion } = await import('../src/server/api/deletion.js');
  const { registerNames } = await import('../src/server/api/names.js');
  app = appOf(registerProjects, registerRuns, registerNewSelection, registerAnalyses, registerDigests, registerCollections, registerSelections, registerDeletion, registerNames);
  setWorld(defaultWorld);
});

const call = async <T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T };
};

async function setUp() {
  const project = db.createProject({
    name: 'Money',
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'Money decisions', exclusions: [] },
    seeds: [defaultWorld.channels.alpha!].map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings: { depth: 2, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
  });
  const walk = await waitForRun(db, (await startRun(project.id)).runId);
  const made = (
    await call<{ runId: string; selectionId: string }>('POST', `/api/selections/${walk.selectionId}/selections`, { relevanceThreshold: 0.2 })
  ).body;
  await waitForRun(db, made.runId);
  const digest = await waitForRun(db, (await call<{ runId: string }>('POST', `/api/selections/${made.selectionId}/digests`)).body.runId);
  return { project, walk, made, digest };
}

async function remove(kind: 'collections' | 'selections', id: string) {
  const { token } = (await call<Deletion>('GET', `/api/${kind}/${id}/deletion`)).body;
  expect((await call('DELETE', `/api/${kind}/${id}`, { token })).status).toBe(200);
}

const run = async (id: string) => (await call<{ run: RunSummary; channels: unknown[] }>('GET', `/api/runs/${id}`)).body;
const selection = async (id: string) => (await call<{ selection: SelectionDetail }>('GET', `/api/selections/${id}`)).body.selection;
const collection = async (id: string) => (await call<{ collection: CollectionDetail }>('GET', `/api/collections/${id}`)).body.collection;

describe('the runs that made what was deleted', () => {
  it('say that their result was deleted, and keep their numbers and events', async () => {
    const { walk, made, digest } = await setUp();
    expect((await run(walk.id)).run.deleted).toEqual([]);
    const events = db.listEvents(walk.id);
    const stats = (await run(walk.id)).run.stats;

    await remove('collections', walk.collectionId!);

    const after = await run(walk.id);
    expect(after.run.deleted).toEqual(['collection', 'selection', 'digest']);
    expect(after.run.stats).toEqual(stats);
    expect(db.listEvents(walk.id)).toEqual(events);
    expect(after.channels).toEqual([]);
    expect((await run(made.runId)).run.deleted).toEqual(['collection', 'selection']);
    expect((await run(digest.id)).run.deleted).toEqual(['collection', 'selection', 'digest']);
  });

  it('tell a deleted digest from one that was never written', async () => {
    const { walk, made, digest } = await setUp();
    await call('DELETE', `/api/digests/${digest.digestId}`);
    expect((await run(digest.id)).run.deleted).toEqual(['digest']);
    // The job that made a selection never wrote a digest.
    expect((await run(made.runId)).run.deleted).toEqual([]);
    expect((await run(walk.id)).run.deleted).toEqual([]);
  });
});

describe('a selection whose source was deleted', () => {
  it('keeps everything and says that the source was deleted', async () => {
    const { walk, made } = await setUp();
    const before = await selection(made.selectionId);
    expect(before.madeFromDeleted).toBe(false);

    await remove('selections', walk.selectionId!);

    const after = await selection(made.selectionId);
    // Only what it was made from is gone, and with it the list of what it asked otherwise.
    expect(after).toEqual({ ...before, madeFromDeleted: true, changed: [] });
  });
});

describe('a collection whose walk selection was deleted', () => {
  it('counts nothing for it, and calls the walk thresholds of an old collection unknown', async () => {
    const { walk } = await setUp();
    // As a collection from before 0.5.0: its snapshot doesn't name the walk's thresholds.
    const d = db.getDb();
    const stored = JSON.parse(String(d.prepare('SELECT snapshot FROM collections WHERE id = ?').get(walk.collectionId!)!.snapshot));
    stored.walkThresholds = { relevanceThreshold: { origin: 'unknown' }, minSignal: { origin: 'unknown' } };
    d.prepare('UPDATE collections SET snapshot = ? WHERE id = ?').run(JSON.stringify(stored), walk.collectionId!);
    expect((await collection(walk.collectionId!)).snapshot!.walkThresholds.relevanceThreshold.origin).toBe('reconstructed');

    await remove('selections', walk.selectionId!);

    const after = await collection(walk.collectionId!);
    expect(after.snapshot!.walkThresholds).toEqual({ relevanceThreshold: { origin: 'unknown' }, minSignal: { origin: 'unknown' } });
    expect(after.counts).toMatchObject({ selectionId: null, droppedByPrefilter: null, judged: null });
  });
});

describe('what is kept in memory', () => {
  it('is dropped with a deleted selection', async () => {
    const { made } = await setUp();
    const { stageCounts } = await import('../src/server/db/selectionPosts.js');
    expect(stageCounts(made.selectionId).read).toBeGreaterThan(0);
    await remove('selections', made.selectionId);
    expect(stageCounts(made.selectionId).read).toBe(0);
  });
});

describe('the texts kept for searching', () => {
  it('are dropped with a deleted collection', async () => {
    const { walk } = await setUp();
    const { foundPosts } = await import('../src/server/db/postSearch.js');
    const { readQuery } = await import('../src/shared/searchQuery.js');
    const query = readQuery('bank');
    expect(foundPosts(walk.collectionId!, query).length).toBeGreaterThan(0);
    await remove('collections', walk.collectionId!);
    expect(foundPosts(walk.collectionId!, query)).toEqual([]);
  });
});

describe('what is kept in memory of a project', () => {
  it('is dropped with the project', async () => {
    const { project, walk, made } = await setUp();
    const { stageCounts } = await import('../src/server/db/selectionPosts.js');
    const { foundPosts } = await import('../src/server/db/postSearch.js');
    const query = (await import('../src/shared/searchQuery.js')).readQuery('bank');
    expect(stageCounts(made.selectionId).read).toBeGreaterThan(0);
    expect(foundPosts(walk.collectionId!, query).length).toBeGreaterThan(0);
    expect((await call('DELETE', `/api/projects/${project.id}`)).status).toBe(200);
    expect(stageCounts(made.selectionId).read).toBe(0);
    expect(foundPosts(walk.collectionId!, query)).toEqual([]);
  });
});

describe('a name', () => {
  const rename = (kind: 'collections' | 'selections', id: string, name: string) => call('PATCH', `/api/${kind}/${id}`, { name });
  const listed = async (projectId: string) => (await call<ProjectCollections>('GET', `/api/projects/${projectId}/collections`)).body.collections[0]!;

  it('is given, trimmed, and taken back again for a collection', async () => {
    const { project, walk } = await setUp();
    const before = await collection(walk.collectionId!);
    expect(before.name).toBeNull();

    expect((await rename('collections', walk.collectionId!, '  Banks, June  ')).status).toBe(200);

    expect((await collection(walk.collectionId!)).name).toBe('Banks, June');
    expect((await listed(project.id)).name).toBe('Banks, June');
    expect((await selection(walk.selectionId!)).collection.name).toBe('Banks, June');
    expect({ ...(await collection(walk.collectionId!)), name: null }).toEqual(before);

    await rename('collections', walk.collectionId!, '   ');
    expect((await collection(walk.collectionId!)).name).toBeNull();
  });

  it('brings the made name back when emptied', async () => {
    const { walk, made } = await setUp();
    const madeName = (await selection(made.selectionId)).name;
    expect(madeName).toBeTruthy();
    await rename('selections', made.selectionId, 'Strict one');
    expect((await selection(made.selectionId)).name).toBe('Strict one');
    await rename('selections', made.selectionId, '');
    expect((await selection(made.selectionId)).name).toBe(madeName);

    await rename('selections', walk.selectionId!, 'The first');
    await rename('selections', walk.selectionId!, ' ');
    expect((await selection(walk.selectionId!)).name).toBeNull();
  });

  it('brings the made name back also where the user named the selection when making it', async () => {
    const { walk } = await setUp();
    const made = (await call<{ runId: string; selectionId: string }>('POST', `/api/selections/${walk.selectionId}/selections`, { relevanceThreshold: 0.2, name: 'Mine' })).body;
    await waitForRun(db, made.runId);
    await rename('selections', made.selectionId, '');
    expect((await selection(made.selectionId)).name).toContain('0.2');
  });

  it('is the made one again where nothing of the given one can be seen, and keeps the joiners inside a word', async () => {
    const { walk, made } = await setUp();
    const madeName = (await selection(made.selectionId)).name;
    const unseen = '\u200b\u200e \u2060';
    await rename('collections', walk.collectionId!, unseen);
    expect((await collection(walk.collectionId!)).name).toBeNull();
    await rename('selections', made.selectionId, unseen);
    expect((await selection(made.selectionId)).name).toBe(madeName);
    await rename('selections', made.selectionId, 'می\u200cخواهم <b>&amp;');
    expect((await selection(made.selectionId)).name).toBe('می\u200cخواهم <b>&amp;');
    const next = (await call<{ runId: string; selectionId: string }>('POST', `/api/selections/${walk.selectionId}/selections`, { relevanceThreshold: 0.2, name: unseen })).body;
    await waitForRun(db, next.runId);
    expect((await selection(next.selectionId)).name).toBe(madeName);
  });

  it('refuses one that is too long, and what is not there', async () => {
    const { walk } = await setUp();
    expect((await rename('collections', walk.collectionId!, 'x'.repeat(121))).status).toBe(400);
    expect((await call('PATCH', `/api/collections/${walk.collectionId}`, {})).status).toBe(400);
    expect((await rename('collections', 'col_no', 'n')).status).toBe(404);
    expect((await rename('selections', 'sel_no', 'n')).status).toBe(404);
  });
});
