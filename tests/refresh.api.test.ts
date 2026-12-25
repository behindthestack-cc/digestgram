import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from './fixtures/bubble.js';
import type { RefreshPreview, RefreshView } from '../src/shared/refresh.js';
import type { Project } from '../src/shared/types.js';

/** Refreshing a collection (#161), over the HTTP API with a fake Telegram and a fake model gateway. */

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
let tg: typeof import('../src/server/telegram.js');

const usage = { inputTokens: 100, outputTokens: 30, costUsd: 0.001 };
const post = (text: string) => ({ text, views: 1000 });
const HARBOUR = 'The harbour council said the new quay opens in spring for every boat in the town.';
const GATE = 'Fishers ask that the northern gate stay open through the winter, as it did before.';
const PIER = 'The old pier will be closed for repairs from Monday until the end of the month, the mayor says.';
const world = (): World => ({
  channels: { alpha: channel('1', 'alpha', 'Alpha'), beta: channel('2', 'beta', 'Beta') },
  similar: { alpha: ['beta'], beta: [] },
  posts: { alpha: [post(HARBOUR), post(GATE)], beta: [post(PIER)] },
});

/** The posts of every request to a reader of the question. */
let readerRequests: string[][] = [];
let failing: 'reader' | 'reconciler' | null = null;

beforeAll(async () => {
  ({ db, llm } = await loadPipeline());
  app = (await import('../src/server/api.js')).buildApp();
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  tg = await import('../src/server/telegram.js');
  const chat = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    if (opts.model === 'test/reconciler') {
      if (failing === 'reconciler') throw new Error('the reconciler broke on purpose');
      return { model: opts.model, usage, text: JSON.stringify({ sections: [{ title: '', statements: [{ text: 'A.', findings: [] }] }] }) };
    }
    if (opts.model === 'test/reader' && !opts.system?.startsWith('You are the filtering editor')) {
      const { posts } = JSON.parse(opts.user) as { posts: { post: number; text: string }[] };
      readerRequests.push(posts.map((p) => p.text));
      if (failing === 'reader') throw new Error('the reader broke on purpose');
      const findings = posts.map((p) => ({ post: p.post, quote: p.text.slice(0, 20), translation: 'T', values: {} }));
      return { model: opts.model, usage, text: JSON.stringify({ findings }) };
    }
    return chat(opts);
  });
  const price = (id: string) => ({ id, name: id, promptPrice: 0.1, completionPrice: 0.2 });
  vi.mocked(llm.listModels).mockImplementation(async () => ({
    chat: ['test/reader', 'test/reconciler', 'test/writer', 'test/filter'].map(price),
    decisions: [price('typesafe/jev-1.14')],
  }) as never);
});

beforeEach(() => {
  setWorld(world());
  readerRequests = [];
  failing = null;
  vi.mocked(llm.chat).mockClear();
  vi.mocked(llm.decide).mockClear();
});

const call = async <T = Record<string, unknown>>(method: 'GET' | 'POST', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T & { error?: string } };
};

let count = 0;
async function newProject(): Promise<Project> {
  const res = await call<{ project: Project }>('POST', '/api/projects', {
    name: `Quay ${++count}`,
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'harbour life', coverage: ['the quay'], sections: ['What happened'], sourceNote: '', filterRules: [] },
    seeds: [{ tgId: '1', username: 'alpha', title: 'Alpha', participants: 50_000 }],
    settings: { depth: 1, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 5, maxSimilarPerChannel: 5, language: 'en' },
  });
  return res.body.project;
}

async function walked(projectId = '') {
  const id = projectId || (await newProject()).id;
  const started = await call<{ runId: string }>('POST', `/api/projects/${id}/runs`, { thenRun: 'nothing' });
  const run = await waitForRun(db, started.body.runId);
  expect(run.status, run.error ?? '').toBe('done');
  return { projectId: id, collectionId: run.collectionId!, selectionId: run.selectionId! };
}

async function asked(selectionId: string) {
  const res = await call<{ runId: string; analysisId: string }>('POST', `/api/selections/${selectionId}/analyses`, {
    question: 'What is said about the harbour?',
    columns: [],
  });
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  const run = await waitForRun(db, res.body.runId);
  expect(run.status, run.error ?? '').toBe('done');
  return res.body.analysisId;
}

async function settled(refreshId: string): Promise<RefreshView> {
  for (let i = 0; i < 400; i++) {
    const { body } = await call<RefreshView>('GET', `/api/refreshes/${refreshId}`);
    if (body.state !== 'running') return body;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('the refresh did not finish');
}

async function refresh(collectionId: string, choice: object = {}) {
  const res = await call<{ refreshId: string }>('POST', `/api/collections/${collectionId}/refresh`, choice);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return settled(res.body.refreshId);
}

const madeOf = (view: RefreshView, kind: string) => view.steps.find((s) => s.result?.kind === kind)!.result!.id;
const textsOf = (collectionId: string) => db.postsInReadingOrder(collectionId).map((p) => p.id).length;
type Finding = { quote: string; number: number; excluded: unknown };
const messages = async (analysisId: string) => ({
  analysis: (await call<{ analysis: { posts: number; postsRead: number } }>('GET', `/api/analyses/${analysisId}`)).body.analysis,
  findings: (await call<{ findings: Finding[] }>('GET', `/api/analyses/${analysisId}/findings`)).body.findings,
});

describe('refreshing a collection', () => {
  it('takes over every finding and asks neither Jev nor a reader when nothing changed', async () => {
    const first = await walked();
    const analysisId = await asked(first.selectionId);
    const before = await messages(analysisId);
    vi.mocked(llm.decide).mockClear();
    readerRequests = [];

    const view = await refresh(first.collectionId);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    const collectionId = madeOf(view, 'collection');
    expect(collectionId).not.toBe(first.collectionId);
    expect(textsOf(collectionId)).toBe(textsOf(first.collectionId));
    expect(llm.decide).not.toHaveBeenCalled();
    expect(readerRequests).toEqual([]);
    const after = await messages(madeOf(view, 'analysis'));
    expect(after.analysis).toMatchObject({ posts: before.analysis.posts, postsRead: before.analysis.postsRead });
    expect(after.findings.map((f) => [f.number, f.quote])).toEqual(before.findings.map((f) => [f.number, f.quote]));
    const line = (await call<{ of: { id: string } }>('GET', `/api/collections/${collectionId}/line`)).body;
    expect(line.of.id).toBe(first.collectionId);
  });

  it('asks a reader about the one new post alone', async () => {
    const first = await walked();
    await asked(first.selectionId);
    readerRequests = [];
    const next = world();
    const NEW = 'A second ferry starts running between the harbour and the island on the first of May.';
    next.posts.beta!.push(post(NEW));
    setWorld(next);

    const view = await refresh(first.collectionId);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(readerRequests).toEqual([[NEW]]);
  });

  it('reads an edited post again and takes over nothing of it', async () => {
    const first = await walked();
    await asked(first.selectionId);
    readerRequests = [];
    const next = world();
    const EDITED = `${HARBOUR} Edited: it is now to open in summer.`;
    next.posts.alpha![0] = post(EDITED);
    setWorld(next);

    const view = await refresh(first.collectionId);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(readerRequests).toEqual([[EDITED]]);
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
    readerRequests = [];
    const next = world();
    next.posts.beta!.push(post('A third crane was set up on the quay this week to unload the grain ships.'));
    setWorld(next);
    failing = 'reconciler';

    const stopped = await refresh(first.collectionId);
    expect(stopped.state).toBe('stopped');
    expect(stopped.steps.at(-1)).toMatchObject({ kind: 'question', state: 'failed' });
    expect(readerRequests).toHaveLength(1);

    failing = null;
    vi.mocked(llm.decide).mockClear();
    const res = await call('POST', `/api/refreshes/${stopped.id}/go-on`);
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    const view = await settled(stopped.id);
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(readerRequests).toHaveLength(1);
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
});
