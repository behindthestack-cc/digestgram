import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from './fixtures/bubble.js';
import type { PromptEntry } from '../src/shared/prompts.js';
import type { Project } from '../src/shared/types.js';
import { appOf, noCheck } from './helpers/appOf.js';

/** “Run now” makes a selection and then what the user chose (#114), over the HTTP API with a fake model gateway. */

fs.writeFileSync(
  process.env.CONFIG_PATH!,
  patchedConfig([
    ["readerModel: ''", 'readerModel: test/reader'],
    ["reconcilerModel: ''", 'reconcilerModel: test/reconciler'],
  ]),
);

let db: Pipeline['db'];
let llm: Pipeline['llm'];
let app: FastifyInstance;
let setSecret: typeof import('../src/server/secrets.js').setSecret;
let cancelRun: (id: string) => void;

const usage = { inputTokens: 100, outputTokens: 30, costUsd: 0.001 };
const KEY = 'sk-or-invented-test-key-000000000000';

const post = (text: string) => ({ text, views: 1000 });
const world: World = {
  channels: { alpha: channel('1', 'alpha', 'Alpha') },
  similar: { alpha: [] },
  posts: {
    alpha: [
      post('The harbour council said the new quay opens in spring for every boat in the town.'),
      post('Fishers ask that the northern gate stay open through the winter, as it did before.'),
    ],
  },
};

interface Sent {
  posts?: { post: number; text: string }[];
  columns: { name: string }[];
}
let readerRequests: string[] = [];
/** Which model call fails, and what runs as it is made. */
let failing: 'reader' | 'writer' | 'proofreader' | 'question-reader' | 'reconciler' | null = null;
let during: (() => void) | null = null;

beforeAll(async () => {
  ({ db, llm } = await loadPipeline());
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerAnalyses } = await import('../src/server/analyses/routes.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerPrompts } = await import('../src/server/api/prompts.js');
  const { registerSelections } = await import('../src/server/selections/routes.js');
  app = appOf(registerProjects, registerStartRun, registerAnalyses, registerQuestions(noCheck), registerPrompts, registerSelections);
  setSecret = (await import('../src/server/secrets.js')).setSecret;
  cancelRun = (await import('../src/server/runs.js')).cancelRun;
  setWorld(world);
  const fallback = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    const digestReader = opts.system?.startsWith('You are the filtering editor');
    if (opts.model === 'test/reconciler') {
      if (failing === 'reconciler') throw new Error('the reconciler broke on purpose');
      return { model: opts.model, usage, text: JSON.stringify({ sections: [{ title: '', statements: [{ text: 'A.', findings: [] }] }] }) };
    }
    if (opts.model === 'test/reader' && !digestReader) {
      readerRequests.push(`${opts.system}\n${opts.user}`);
      during?.();
      if (failing === 'question-reader') throw new Error('the reader broke on purpose');
      const user = JSON.parse(opts.user) as Sent;
      const findings = user.posts!.map((p) => ({ post: p.post, quote: p.text.slice(0, 20), translation: 'T', values: {} }));
      return { model: opts.model, usage, text: JSON.stringify({ findings }) };
    }
    if (digestReader) {
      during?.();
      if (failing === 'reader') throw new Error('the reader broke on purpose');
    }
    if (opts.system?.startsWith('You are a proofreader') && failing === 'proofreader') throw new Error('the proofreader broke on purpose');
    if (opts.model === 'test/writer' && failing === 'writer') throw new Error('the writer broke on purpose');
    return fallback(opts);
  });
});

beforeEach(() => {
  setSecret('llm.apiKey', KEY);
  readerRequests = [];
  failing = null;
  during = null;
  vi.mocked(llm.chat).mockClear();
});

const call = async <T = Record<string, unknown>>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T & { error?: string } };
};

let count = 0;
const settings = { depth: 1, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 5, maxSimilarPerChannel: 5, language: 'en' };
const fields = () => ({
  name: `Quay ${++count}`,
  brief: { description: 'd', answers: [], keywords: [], topicStatement: 'harbour life', coverage: ['the quay'], sections: ['What happened'], sourceNote: '', filterRules: [] },
  seeds: [{ tgId: '1', username: 'alpha', title: 'Alpha', participants: 50_000 }],
});
/** A project as 0.5.0 left it: without the choice. */
const oldProject = () => db.createProject({ ...fields(), settings });
const newProject = async () => (await call<{ project: Project }>('POST', '/api/projects', { ...fields(), settings })).body.project;
const stored = (id: string) => db.getProject(id)!;

async function start(projectId: string, body: object = {}) {
  const res = await call<{ runId: string }>('POST', `/api/projects/${projectId}/runs`, body);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return waitForRun(db, res.body.runId);
}
const chatModels = () => vi.mocked(llm.chat).mock.calls.map(([o]) => o.model);
const selectionOf = async (run: { selectionId: string | null }) =>
  (await call<{ selection: { status: string; stages: { kept: number } } }>('GET', `/api/selections/${run.selectionId}`)).body.selection;

describe('the choice a project remembers', () => {
  it('is “nothing” for a new project', async () => {
    expect((await newProject()).settings.thenRun).toBe('nothing');
  });

  it('is not added to a project from before by running it, and it runs the digest', async () => {
    const project = oldProject();
    const run = await start(project.id);
    expect(run.status, run.error ?? '').toBe('done');
    expect(run.digestId).not.toBeNull();
    expect(stored(project.id).settings).not.toHaveProperty('thenRun');
    expect(run.stats).not.toHaveProperty('thenRun');
  });

  it('is the last one a run was started with', async () => {
    const project = oldProject();
    await start(project.id, { thenRun: 'nothing' });
    expect(stored(project.id).settings.thenRun).toBe('nothing');
    const again = await start(project.id);
    expect(again.digestId).toBeNull();
    await start(project.id, { thenRun: 'digest' });
    expect(stored(project.id).settings.thenRun).toBe('digest');
  });

  it('leaves alone what was changed in the project while the run was being started', async () => {
    const project = oldProject();
    const tg = vi.mocked(await import('../src/server/telegram.js'));
    const status = tg.status.getMockImplementation()!;
    tg.status.mockImplementationOnce(async () => {
      await call('PATCH', `/api/projects/${project.id}`, { name: 'Renamed meanwhile', settings: { ...settings, depth: 0 } });
      return status();
    });
    await start(project.id, { thenRun: 'nothing' });
    expect(stored(project.id)).toMatchObject({ name: 'Renamed meanwhile', settings: { depth: 0, thenRun: 'nothing' } });
  });

  it('is not taken from a request that names no prompt that exists', async () => {
    const project = await newProject();
    const res = await call('POST', `/api/projects/${project.id}/runs`, { thenRun: 'prm_gone' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('This prompt doesn’t exist any more. Choose what to run.');
    expect(stored(project.id).settings.thenRun).toBe('nothing');
    expect(db.listRuns(project.id)).toEqual([]);
  });
});

describe('“then run: nothing”', () => {
  it('ends with a finished selection and asks no chat model', async () => {
    const run = await start((await newProject()).id);
    expect(run.status, run.error ?? '').toBe('done');
    expect(run.digestId).toBeNull();
    expect(chatModels()).toEqual([]);
    expect(run.stats.thenRun).toEqual({ choice: 'nothing' });
    expect((await selectionOf(run)).status).toBe('finished');
    expect(db.listEvents(run.id).at(-1)!.message).toBe('Selection ready: 2 of 2 posts kept');
  });
});

describe('“then run: a prompt”', () => {
  it('asks it as it is asked by hand, in a run of its own', async () => {
    const project = await newProject();
    const run = await start(project.id, { thenRun: 'positions' });
    expect(run.status, run.error ?? '').toBe('done');
    expect(run.digestId).toBeNull();
    const then = run.stats.thenRun!;
    expect(then).toMatchObject({ choice: 'positions', name: 'Who holds which position' });
    const question = await waitForRun(db, then.runId!);
    expect(question.status, question.error ?? '').toBe('done');
    expect(question.analysisId).toBe(then.analysisId);
    expect(question.stats.promptId).toBe('positions');
    const fromRun = readerRequests.splice(0);

    // A changed question says nothing of what the prompt costs.
    const changed = await call<{ runId: string }>('POST', `/api/selections/${run.selectionId}/analyses`, { question: 'Another one?', columns: [], basedOn: { prompt: 'positions' } });
    expect((await waitForRun(db, changed.body.runId)).stats).not.toHaveProperty('promptId');
    readerRequests = [];

    const { prompts } = (await call<{ prompts: PromptEntry[] }>('GET', '/api/prompts')).body;
    const byHand = await call<{ runId: string }>('POST', `/api/selections/${run.selectionId}/analyses`, {
      ...prompts.find((p) => p.id === 'positions')!.values,
      basedOn: { prompt: 'positions' },
    });
    await waitForRun(db, byHand.body.runId);
    expect(fromRun).toEqual(readerRequests);
  });

  it('that was deleted since ends the run with the selection, and says why', async () => {
    const saved = await call<{ prompt: PromptEntry }>('POST', '/api/prompts', { name: 'Quay dates', values: { question: 'When does it open?', columns: [] } });
    const project = await newProject();
    await start(project.id, { thenRun: saved.body.prompt.id });
    await call('DELETE', `/api/prompts/${saved.body.prompt.id}`);
    const run = await start(project.id);
    expect(run.status).toBe('failed');
    expect(run.error).toBe('The walk and the selection are finished, but nothing was run on them: the prompt chosen for this project was deleted.');
    expect((await selectionOf(run)).status).toBe('finished');
  });

  it('that is deleted during the walk is named', async () => {
    const saved = await call<{ prompt: PromptEntry }>('POST', '/api/prompts', { name: 'Quay boats', values: { question: 'Which boats?', columns: [] } });
    const tg = vi.mocked(await import('../src/server/telegram.js'));
    const fetch = tg.fetchPosts.getMockImplementation()!;
    tg.fetchPosts.mockImplementationOnce(async (...args) => {
      await call('DELETE', `/api/prompts/${saved.body.prompt.id}`);
      return fetch(...args);
    });
    const run = await start((await newProject()).id, { thenRun: saved.body.prompt.id });
    expect(run.error).toBe('The walk and the selection are finished, but nothing was run on them: the prompt “Quay boats” was deleted.');
  });

  it('that can’t be started keeps the selection and says why', async () => {
    setSecret('llm.apiKey', null);
    const run = await start((await newProject()).id, { thenRun: 'positions' });
    expect(run.status).toBe('failed');
    expect(run.error).toMatch(/^The walk and the selection are finished, but “Who holds which position” couldn’t be asked: No OpenRouter key/);
    expect((await selectionOf(run)).status).toBe('finished');
  });
});

describe.each(['nothing', 'digest', 'positions'])('a failure or a cancel during the walk, then run %s', (choice) => {
  it('runs nothing after it when the walk fails', async () => {
    const project = db.createProject({ ...fields(), seeds: [{ tgId: '9', username: 'nowhere', title: 'Nowhere', participants: 1 }], settings });
    const run = await start(project.id, { thenRun: choice });
    expect(run.status).toBe('failed');
    expect(chatModels()).toEqual([]);
  });

  it('runs nothing after a cancel', async () => {
    const tg = vi.mocked(await import('../src/server/telegram.js'));
    const fetch = tg.fetchPosts.getMockImplementation()!;
    tg.fetchPosts.mockImplementationOnce(async (...args) => {
      cancelRun(db.listRuns().find((r) => r.status === 'running')!.id);
      return fetch(...args);
    });
    const run = await start(oldProject().id, { thenRun: choice });
    expect(run.status).toBe('cancelled');
    expect(chatModels()).toEqual([]);
  });
});

describe('a failure or a cancel in what follows the selection', () => {
  it('of the digest’s writer keeps the selection, from which the digest can be written', async () => {
    failing = 'writer';
    const run = await start(oldProject().id);
    expect(run.status).toBe('failed');
    expect(run.error).toMatch(/broke on purpose/);
    expect((await selectionOf(run)).status).toBe('finished');
    failing = null;
    const again = await call<{ runId: string }>('POST', `/api/selections/${run.selectionId}/digests`, {});
    expect((await waitForRun(db, again.body.runId)).digestId).not.toBeNull();
  });

  it('of the digest’s readers or proofreader is said, and the digest is written all the same', async () => {
    failing = 'reader';
    const unread = await start(oldProject().id);
    expect(unread.status, unread.error ?? '').toBe('done');
    expect(unread.digestId).not.toBeNull();
    expect(unread.stats.reading).toMatchObject({ postsRead: 0, partsFailed: 1, note: expect.stringMatching(/^2 posts were not read by a reader/) });

    failing = 'proofreader';
    const unproofed = await start(oldProject().id);
    expect(unproofed.status, unproofed.error ?? '').toBe('done');
    expect(unproofed.digestId).not.toBeNull();
    expect(db.listEvents(unproofed.id).map((e) => e.message)).toContainEqual(expect.stringMatching(/^Proofreading failed, the digest keeps the writer's wording/));
  });

  it('cancels the digest while its readers read, as for a digest started by hand', async () => {
    during = () => cancelRun(db.listRuns().find((r) => r.status === 'running')!.id);
    const run = await start(oldProject().id);
    expect(run.status).toBe('cancelled');
    expect(run.digestId).toBeNull();
    expect(chatModels()).not.toContain('test/writer');
    expect((await selectionOf(run)).status).toBe('finished');
  });

  it('of the question’s readers or reconciler fails the question’s run, not the walk', async () => {
    for (const model of ['question-reader', 'reconciler'] as const) {
      failing = model;
      const run = await start((await newProject()).id, { thenRun: 'positions' });
      expect(run.status, run.error ?? '').toBe('done');
      expect((await waitForRun(db, run.stats.thenRun!.runId!)).status).toBe('failed');
      expect((await selectionOf(run)).status).toBe('finished');
    }
  });

  it('starts no question when the walk is cancelled while the question is prepared', async () => {
    const snapshotFor = await import('../src/server/questions/snapshotFor.js');
    const make = snapshotFor.snapshotFor;
    const preparing = vi.spyOn(snapshotFor, 'snapshotFor').mockImplementationOnce((...of) => {
      cancelRun(db.listRuns().find((r) => r.status === 'running')!.id);
      return make(...of);
    });
    const project = await newProject();
    const run = await start(project.id, { thenRun: 'positions' });
    preparing.mockRestore();
    expect(run.status, run.error ?? '').toBe('cancelled');
    expect(db.listRuns(project.id).map((r) => r.kind)).not.toContain('question');
    expect((await call<{ analyses: unknown[] }>('GET', `/api/projects/${project.id}/analyses`)).body.analyses).toEqual([]);
  });

  it('cancels the question on its own run and keeps the selection', async () => {
    during = () => cancelRun(db.listRuns().find((r) => r.status === 'running' && r.kind === 'question')!.id);
    const run = await start((await newProject()).id, { thenRun: 'positions' });
    expect((await waitForRun(db, run.stats.thenRun!.runId!)).status).toBe('cancelled');
    expect((await selectionOf(run)).status).toBe('finished');
  });
});

describe('a failure while the criteria are asked, with a walk topic of its own', () => {
  it.each(['nothing', 'digest', 'positions'])('runs nothing after it (%s)', async (choice) => {
    const project = db.createProject({ ...fields(), walkTopic: { topicStatement: 'boats', coverage: [] }, settings });
    const decide = vi.mocked(llm.decide);
    const ask = decide.getMockImplementation()!;
    decide.mockImplementation(async (opts) => {
      if (JSON.stringify(opts).includes('harbour life')) throw new Error('jev broke on purpose');
      return ask(opts);
    });
    const run = await start(project.id, { thenRun: choice });
    decide.mockImplementation(ask);
    expect(run.status).toBe('failed');
    expect(chatModels()).toEqual([]);
  });
});
