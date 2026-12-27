import fs from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { defaultWorld, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline } from './fixtures/bubble.js';
import type { Deletion } from '../src/shared/deletion.js';
import type { SelectionPreview } from '../src/shared/newSelection.js';
import { appOf } from './helpers/appOf.js';

/** New selections with other criteria (#88) where a selection they start from or take answers from was deleted (#90). */

// Runs while the price of the model is looked up, which is when a request waits.
const price = vi.hoisted(() => ({ meanwhile: async (): Promise<void> => {} }));
vi.mock('../src/server/selections/estimate.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/server/selections/estimate.js')>();
  const jevPrice = async () => {
    await price.meanwhile();
    return { prompt: 0.15, completion: 0 };
  };
  return { ...actual, jevPrice };
});

let db: Pipeline['db'];
let llm: Pipeline['llm'];
let app: FastifyInstance;
let startRun: Pipeline['startRun'];
let walkSelection: string;

beforeAll(async () => {
  fs.writeFileSync(process.env.CONFIG_PATH!, patchedConfig());
  ({ db, llm, startRun } = await loadPipeline());
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  const { registerDeletion } = await import('../src/server/api/deletion.js');
  app = appOf(registerProjects, registerNewSelection, registerDeletion);
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  setWorld(defaultWorld);
});

beforeEach(async () => {
  price.meanwhile = async () => {};
  const project = db.createProject({
    name: 'Money',
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'Money decisions', exclusions: [] },
    seeds: [defaultWorld.channels.alpha!].map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings: { depth: 2, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
  });
  walkSelection = (await waitForRun(db, (await startRun(project.id)).runId)).selectionId!;
  vi.mocked(llm.decide).mockClear();
});

const call = async <T>(method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T };
};
const remove = async (id: string) => {
  const { token } = (await call<Deletion>('GET', `/api/selections/${id}/deletion`)).body;
  expect((await call('DELETE', `/api/selections/${id}`, { token })).status).toBe(200);
};
const preview = async (from: string, body: object) =>
  (await call<{ preview: SelectionPreview }>('POST', `/api/selections/${from}/preview`, body)).body.preview;
const start = (from: string, body: object) =>
  call<{ runId: string; selectionId: string; error?: string }>('POST', `/api/selections/${from}/selections`, body);
const make = async (from: string, body: object) => {
  const { status, body: made } = await start(from, body);
  expect(status, JSON.stringify(made)).toBe(202);
  return { ...made, run: await waitForRun(db, made.runId) };
};
const about = (topicStatement: string) => ({ criteria: { topicStatement } });
const count = (table: string) => Number(db.getDb().prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n);

describe('a selection deleted while a request about it waits', () => {
  it('gets no preview of nothing, but is said to be gone', async () => {
    price.meanwhile = () => remove(walkSelection);
    const res = await call<{ error: string }>('POST', `/api/selections/${walkSelection}/preview`, about('Ferries'));
    expect(res.status, JSON.stringify(res.body).slice(0, 200)).toBe(404);
    expect(res.body.error).toMatch(/not found/);
  });

  it('starts no job', async () => {
    price.meanwhile = () => remove(walkSelection);
    const runs = count('runs');
    const res = await start(walkSelection, about('Ferries'));
    expect(res.status).toBe(404);
    expect(count('runs')).toBe(runs);
    expect(llm.decide).not.toHaveBeenCalled();
  });
});

describe('stored answers that were deleted', () => {
  it('are asked for again only after the cost was seen again', async () => {
    const ferries = await make(walkSelection, about('Ferries'));
    const seen = await preview(walkSelection, about('Ferries'));
    expect(seen.ask!.posts).toBe(0);
    await remove(ferries.selectionId);
    vi.mocked(llm.decide).mockClear();
    const runs = count('runs');

    const res = await start(walkSelection, { ...about('Ferries'), shownPosts: seen.ask!.posts });

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/cost/);
    expect(count('runs')).toBe(runs);
    const now = await preview(walkSelection, about('Ferries'));
    expect(now.ask!.posts).toBeGreaterThan(0);
    const made = await make(walkSelection, { ...about('Ferries'), shownPosts: now.ask!.posts });
    expect(vi.mocked(llm.decide).mock.calls).toHaveLength(now.ask!.requests);
    expect(made.run.stats.estimate!.posts).toBe(now.ask!.posts);
  });

  it('leave the form, the estimate and asking again working when it was those of the walk', async () => {
    const ferries = await make(walkSelection, about('Ferries'));
    await remove(walkSelection);
    vi.mocked(llm.decide).mockClear();

    const seen = await preview(ferries.selectionId, about('Money decisions'));
    expect(seen.ask).toMatchObject({ reused: 0, blocked: null });
    expect(seen.ask!.costUsd).toBeGreaterThan(0);
    vi.mocked(llm.decide).mockRejectedValue(new Error('down'));
    const failed = await make(ferries.selectionId, about('Money decisions'));
    vi.mocked(llm.decide).mockReset();
    expect(failed.run.status).toBe('failed');

    const again = await preview(failed.selectionId, { askAgain: true });
    expect(again.ask!.posts).toBe(seen.ask!.posts);
  });
});

describe('the texts that a preview keeps in memory', () => {
  const longer = { prefilter: { minTextLength: 41 } };
  const kept = async (collectionId: string) => {
    const { textsOfCollection } = await import('../src/server/selections/kept.js');
    const { appliedRules, prefilterStored } = await import('../src/server/selections/prefiltering.js');
    const { getConfig } = await import('../src/server/config.js');
    return { texts: textsOfCollection(collectionId).size, judged: prefilterStored(collectionId, appliedRules(null, getConfig().prefilter).rules).size };
  };

  it.each(['collection', 'project'] as const)('go with their %s', async (what) => {
    const { projectId, collectionId } = db.selectionRecord(walkSelection)!;
    await preview(walkSelection, { ...longer, ...about('Tide pools') });
    const before = await kept(collectionId);
    expect(before.texts).toBeGreaterThan(0);
    expect(before.judged).toBe(before.texts);
    if (what === 'project') expect((await call('DELETE', `/api/projects/${projectId}`)).status).toBe(200);
    else {
      const { token } = (await call<Deletion>('GET', `/api/collections/${collectionId}/deletion`)).body;
      expect((await call('DELETE', `/api/collections/${collectionId}`, { token })).status).toBe(200);
    }
    expect(await kept(collectionId)).toEqual({ texts: 0, judged: 0 });
  });
});
