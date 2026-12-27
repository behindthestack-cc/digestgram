import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { defaultWorld, loadPipeline, setWorld, waitForRun, type Pipeline } from './fixtures/bubble.js';
import type { Deletion, DeletionList } from '../src/shared/deletion.js';
import { appOf } from './helpers/appOf.js';

/** Renaming and deleting collections and selections (#90). */

// A selection job yields between its batches, which is where a test can hold it.
const hold = vi.hoisted(() => ({ until: null as Promise<void> | null }));
vi.mock('node:timers/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:timers/promises')>();
  return { ...actual, setImmediate: async () => await (hold.until ?? actual.setImmediate()) };
});

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let app: FastifyInstance;

beforeAll(async () => {
  ({ db, startRun, llm } = await loadPipeline());
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  const { registerAnalyses } = await import('../src/server/analyses/routes.js');
  const { registerSelections } = await import('../src/server/selections/routes.js');
  const { registerDeletion } = await import('../src/server/api/deletion.js');
  app = appOf(registerProjects, registerNewSelection, registerAnalyses, registerSelections, registerDeletion);
  setWorld(defaultWorld);
});

const call = async <T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T };
};

const makeProject = (name: string) =>
  db.createProject({
    name,
    brief: { description: 'd', answers: [], keywords: [], topicStatement: `Money decisions of ${name}`, exclusions: [] },
    seeds: [defaultWorld.channels.alpha!].map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings: { depth: 2, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
  });

async function walk(projectId: string) {
  const run = await waitForRun(db, (await startRun(projectId)).runId);
  expect(run.status, run.error ?? '').toBe('done');
  return run;
}

async function newSelection(from: string, body: object = { relevanceThreshold: 0.2 }) {
  const res = await call<{ runId: string; selectionId: string }>('POST', `/api/selections/${from}/selections`, body);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  await waitForRun(db, res.body.runId);
  return res.body;
}

async function writeFrom(selectionId: string) {
  const res = await call<{ runId: string }>('POST', `/api/selections/${selectionId}/digests`);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return waitForRun(db, res.body.runId);
}

/** Every row of every table. */
function everything(): Record<string, Record<string, unknown>[]> {
  const d = db.getDb();
  const tables = d.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('run_posts', 'run_channels', 'run_edges') ORDER BY name").all();
  return Object.fromEntries(
    tables.map(({ name }) => [
      name as string,
      d.prepare(`SELECT * FROM ${name as string}`).all().map((r) => ({ ...r })).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    ]),
  );
}

/** The rows as they should be once these selections, and maybe their collection, are gone. */
function without(before: ReturnType<typeof everything>, selectionIds: string[], collectionId?: string) {
  const selections = new Set(selectionIds);
  const analyses = new Set(before.analyses!.filter((a) => selections.has(a.selection_id as string)).map((a) => a.id));
  // What a run kept of its scope check (#148) goes with its question or digest.
  const ofRuns = new Set([
    ...before.runs!.filter((r) => selections.has(r.selection_id as string) || analyses.has(r.analysis_id as string)).map((r) => r.id),
    ...before.digests!.filter((g) => analyses.has(g.analysis_id as string)).map((g) => g.run_id),
  ]);
  const gone: Record<string, (row: Record<string, unknown>) => boolean> = {
    checks_of_runs: (r) => ofRuns.has(r.run_id as string),
    collections: (r) => r.id === collectionId,
    collection_channels: (r) => r.collection_id === collectionId,
    collection_edges: (r) => r.collection_id === collectionId,
    collection_posts: (r) => r.collection_id === collectionId,
    selections: (r) => selections.has(r.id as string),
    selection_posts: (r) => selections.has(r.selection_id as string),
    analyses: (r) => analyses.has(r.id as string),
    filter_verdicts: (r) => analyses.has(r.analysis_id as string),
    analysis_parts: (r) => analyses.has(r.analysis_id as string),
    digests: (r) => analyses.has(r.analysis_id as string),
  };
  const expected = Object.fromEntries(
    Object.entries(before).map(([table, rows]) => [table, rows.filter((r) => !gone[table]?.(r))]),
  );
  expected.runs = expected.runs!
    .map((r) => ({
      ...r,
      collection_id: r.collection_id === collectionId ? null : r.collection_id,
      selection_id: selections.has(r.selection_id as string) ? null : r.selection_id,
      analysis_id: analyses.has(r.analysis_id as string) ? null : r.analysis_id,
    }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return expected;
}

const asked = async (kind: 'collections' | 'selections', id: string) => {
  const res = await call<Deletion>('GET', `/api/${kind}/${id}/deletion`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
};
const remove = <T = { deleted: DeletionList }>(kind: 'collections' | 'selections', id: string, token: string) =>
  call<T>('DELETE', `/api/${kind}/${id}`, { token });

/** A project with two collections, the first with two selections and two digests; and a second project beside it. */
async function bubble(name: string) {
  const project = makeProject(name);
  const first = await walk(project.id);
  const other = await newSelection(first.selectionId!);
  const digest = await writeFrom(other.selectionId);
  const second = await walk(project.id);
  const beside = makeProject(`${name} beside`);
  const theirs = await walk(beside.id);
  await writeFrom(theirs.selectionId!);
  return { project, first, other, digest, second };
}

describe('deleting a selection', () => {
  it('takes its verdicts, analyses and digests, exactly as listed, and nothing else', async () => {
    const { first, other, digest } = await bubble('Alpha');
    const { list, token, inUse } = await asked('selections', other.selectionId);
    expect(inUse).toBeNull();
    expect(list.selections.map((s) => s.id)).toEqual([other.selectionId]);
    expect(list.digests.map((d) => d.id)).toEqual([digest.digestId]);
    expect(list.posts).toBe(0);
    expect(list.otherSelections).toBe(1);
    expect(list.runs.map((r) => r.id).sort()).toEqual([other.runId, digest.id].sort());

    const before = everything();
    const res = await remove('selections', other.selectionId, token);

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.deleted).toEqual(list);
    expect(everything()).toEqual(without(before, [other.selectionId]));
    expect((await call('GET', `/api/selections/${other.selectionId}`)).status).toBe(404);
    expect((await call('GET', `/api/selections/${first.selectionId}`)).status).toBe(200);
    expect((await asked('selections', first.selectionId!)).list.otherSelections).toBe(0);
  });
});

describe('deleting a collection', () => {
  it('takes its posts, selections and digests, exactly as listed, and nothing else', async () => {
    const { first, other, digest } = await bubble('Beta');
    const { list, token } = await asked('collections', first.collectionId!);
    expect(list.selections.map((s) => s.id).sort()).toEqual([first.selectionId, other.selectionId].sort());
    expect(list.digests.map((d) => d.id).sort()).toEqual([first.digestId, digest.digestId].sort());
    expect(list.runs.map((r) => r.id).sort()).toEqual([first.id, other.runId, digest.id].sort());
    const before = everything();
    expect(list.posts).toBe(before.collection_posts!.filter((p) => p.collection_id === first.collectionId).length);

    const res = await remove('collections', first.collectionId!, token);

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.deleted).toEqual(list);
    expect(everything()).toEqual(without(before, list.selections.map((s) => s.id), first.collectionId!));
  });

  it('refuses what was not there', async () => {
    expect((await call('GET', '/api/collections/col_no/deletion')).status).toBe(404);
    expect((await call('GET', '/api/selections/sel_no/deletion')).status).toBe(404);
    expect((await remove('collections', 'col_no', 'x')).status).toBe(404);
  });

  it('deletes nothing when what goes with it changed since the list was shown', async () => {
    const { first } = await bubble('Gamma');
    const { token } = await asked('collections', first.collectionId!);
    const late = await newSelection(first.selectionId!);
    const before = everything();

    const res = await remove<{ error: string } & Deletion>('collections', first.collectionId!, token);

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/changed/);
    expect(res.body.list.selections.map((s) => s.id)).toContain(late.selectionId);
    expect(everything()).toEqual(before);
    expect((await remove('collections', first.collectionId!, res.body.token)).status).toBe(200);
  });
});

describe('what a running job uses', () => {
  type Refusal = { error: string } & Deletion;

  /** Run `check` while the job that `start` starts is inside a call of a model of this name. */
  async function during(model: 'jev' | 'writer', start: () => Promise<string>, check: (runId: () => string) => Promise<void>) {
    const fake = model === 'jev' ? vi.mocked(llm.decide) : vi.mocked(llm.chat);
    const real = fake.getMockImplementation()! as (o: any) => Promise<any>;
    let release!: () => void;
    let entered!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const inside = new Promise<void>((r) => (entered = r));
    fake.mockImplementation(async (opts: any) => {
      if (model === 'jev' || opts.model === 'test/writer') {
        entered();
        await held;
      }
      return real(opts);
    });
    try {
      const runId = await start();
      await inside;
      await check(() => runId);
      release();
      await waitForRun(db, runId);
    } finally {
      release();
      fake.mockImplementation(real);
    }
  }

  async function refused(kind: 'collections' | 'selections', id: string, runId: string, job: string) {
    const { inUse, token } = await asked(kind, id);
    expect(inUse).toEqual({ runId, kind: job });
    const there = () => {
      const all = everything();
      return ['collections', 'collection_posts', 'selections', 'analyses', 'digests', 'runs'].map((t) => all[t]!.map((r) => r.id));
    };
    const before = there();
    const res = await remove<Refusal>(kind, id, token);
    expect(res.status).toBe(409);
    expect(res.body.inUse).toEqual({ runId, kind: job });
    expect(res.body.error).toContain(job);
    expect(there().map((ids) => ids.sort())).toEqual(before.map((ids) => ids.sort()));
    return res.body.error;
  }

  /** The same for the project they are in, in the same words. */
  async function projectRefused(projectId: string, runId: string, job: string, words: string) {
    const res = await call<Refusal>('DELETE', `/api/projects/${projectId}`);
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(res.body).toEqual({ error: words, inUse: { runId, kind: job } });
    expect(db.getProject(projectId)).not.toBeNull();
  }

  it('is not deleted while a walk writes into it', async () => {
    const project = makeProject('Delta');
    await during(
      'jev',
      async () => (await startRun(project.id)).runId,
      async (runId) => {
        const run = db.getRun(runId())!;
        await refused('collections', run.collectionId!, run.id, 'walk');
        const words = await refused('selections', run.selectionId!, run.id, 'walk');
        await projectRefused(project.id, run.id, 'walk', words);
        // A job in one project keeps no other from being deleted.
        expect((await call('DELETE', `/api/projects/${makeProject('Beside Delta').id}`)).status).toBe(200);
      },
    );
    expect((await call('DELETE', `/api/projects/${project.id}`)).body).toEqual({ ok: true });
    expect(db.getProject(project.id)).toBeNull();
  });

  it('is not deleted while a digest is written from it', async () => {
    const project = makeProject('Epsilon');
    const done = await walk(project.id);
    await during(
      'writer',
      async () => (await call<{ runId: string }>('POST', `/api/selections/${done.selectionId}/digests`)).body.runId,
      async (runId) => {
        await refused('selections', done.selectionId!, runId(), 'digest');
        const words = await refused('collections', done.collectionId!, runId(), 'digest');
        await projectRefused(project.id, runId(), 'digest', words);
      },
    );
  });

  it('is not deleted while a selection is made from it, nor is its collection', async () => {
    const project = makeProject('Zeta');
    const done = await walk(project.id);
    let release!: () => void;
    hold.until = new Promise<void>((r) => (release = r));
    const started = await call<{ runId: string; selectionId: string }>('POST', `/api/selections/${done.selectionId}/selections`, {
      relevanceThreshold: 0.3,
    });
    expect(db.getRun(started.body.runId)!.status).toBe('running');
    await refused('selections', done.selectionId!, started.body.runId, 'selection');
    await refused('selections', started.body.selectionId, started.body.runId, 'selection');
    const words = await refused('collections', done.collectionId!, started.body.runId, 'selection');
    await projectRefused(project.id, started.body.runId, 'selection', words);
    hold.until = null;
    release();
    await waitForRun(db, started.body.runId);
    expect((await asked('selections', done.selectionId!)).inUse).toBeNull();
  });

  it('gives a job that starts from something just deleted a clear error and leaves nothing behind', async () => {
    const project = makeProject('Eta');
    const done = await walk(project.id);
    const { token } = await asked('collections', done.collectionId!);
    await remove('collections', done.collectionId!, token);
    const before = everything();
    const gone = { projectId: project.id, collectionId: done.collectionId!, stats: db.emptyStats() };
    expect(() => db.createSelectionRun({ ...gone, fromSelectionId: done.selectionId!, name: 'n' })).toThrow(/deleted/);
    expect(() => db.createDigestRun({ ...gone, selectionId: done.selectionId! })).toThrow(/deleted/);
    expect(everything()).toEqual(before);
  });
});

describe('deleting a project (#93)', () => {
  it('lists what goes with it, refuses a list that is out of date, and then deletes what it listed', async () => {
    const project = makeProject('doomed');
    const run = await walk(project.id);
    const first = (await call<Deletion>('GET', `/api/projects/${project.id}/deletion`)).body;
    expect(first.inUse).toBeNull();
    expect(first.list).toMatchObject({ kind: 'project', name: 'doomed', collections: 1 });
    expect(first.list.selections.map((s) => s.id)).toEqual([run.selectionId]);
    expect(first.list.digests.map((d) => d.id)).toEqual([run.digestId]);
    expect(first.list.runs.map((r) => r.id)).toEqual([run.id]);
    expect(first.list.posts).toBeGreaterThan(0);

    await newSelection(run.selectionId!);
    const stale = await call<Deletion & { error: string }>('DELETE', `/api/projects/${project.id}`, { token: first.token });
    expect(stale.status).toBe(409);
    expect(stale.body.list.selections).toHaveLength(2);
    expect(db.getProject(project.id)).not.toBeNull();

    const done = await call<{ ok: boolean }>('DELETE', `/api/projects/${project.id}`, { token: stale.body.token });
    expect(done.status).toBe(200);
    expect(db.getProject(project.id)).toBeNull();
  });

  it('is not kept from it by a run that is only stored as running, because its server was stopped', async () => {
    const project = makeProject('Left running');
    const run = await walk(project.id);
    db.getDb().prepare("UPDATE runs SET status = 'running' WHERE id = ?").run(run.id);
    const asked = await call<Deletion>('GET', `/api/projects/${project.id}/deletion`);
    expect(asked.body.inUse).toBeNull();
    expect(await call('DELETE', `/api/projects/${project.id}`, { token: asked.body.token })).toEqual({ status: 200, body: { ok: true } });
    expect(db.getProject(project.id)).toBeNull();
  });

  it('still takes a request without a list, as before', async () => {
    const project = makeProject('plain');
    expect((await call('DELETE', `/api/projects/${project.id}`)).status).toBe(200);
    expect((await call('GET', `/api/projects/${project.id}/deletion`)).status).toBe(404);
  });
});
