// The app with a fake Telegram and a fake model gateway, for the tests of refreshing a collection (#161).
// A test says which routes it asks with `asks`. `newProject` asks those of projects, `walked` that of
// startRun, `asked` and `messages` those of questions, and `refresh` and `settled` those of refresh, so a
// test names those of the functions it uses too.
import { beforeAll, beforeEach, expect, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from '../fixtures/bubble.js';
import type { RefreshPreview, RefreshView } from '../../src/shared/refresh.js';
import type { Project } from '../../src/shared/types.js';

fs.writeFileSync(
  process.env.CONFIG_PATH!,
  patchedConfig([
    ["readerModel: ''", 'readerModel: test/reader'],
    ["reconcilerModel: ''", 'reconcilerModel: test/reconciler'],
  ]),
);

export let db: Pipeline['db'];
export let llm: Pipeline['llm'];
export let app: FastifyInstance;
export let tg: typeof import('../../src/server/telegram.js');

let buildOwn: (() => Promise<FastifyInstance>) | null = null;
/** Takes the app of the test: `build` imports the routes it asks and returns `appOf` of them. Call it at the top of the file. */
export function asks(build: () => Promise<FastifyInstance>): void {
  buildOwn = build;
}

/** A model on the subscription is answered as the fake answers the OpenRouter model in its place. */
export function standingFor(opts: { model: string; system?: string; user: string }): string {
  if (!opts.model.startsWith('claude-subscription/')) return opts.model;
  if (opts.system?.startsWith('You are the filtering editor') || opts.system?.startsWith('You are a proofreader')) return 'test/filter';
  if (opts.model.includes('haiku')) return 'test/reader';
  return opts.user.includes('"findings"') ? 'test/reconciler' : 'test/writer';
}

const usage = { inputTokens: 100, outputTokens: 30, costUsd: 0.001 };
export const post = (text: string) => ({ text, views: 1000, comments: 1 });
export const HARBOUR = 'The harbour council said the new quay opens in spring for every boat in the town.';
export const GATE = 'Fishers ask that the northern gate stay open through the winter, as it did before.';
export const PIER = 'The old pier will be closed for repairs from Monday until the end of the month, the mayor says.';
export const world = (): World => ({
  channels: { alpha: channel('1', 'alpha', 'Alpha'), beta: channel('2', 'beta', 'Beta') },
  similar: { alpha: ['beta'], beta: [] },
  posts: { alpha: [post(HARBOUR), post(GATE)], beta: [post(PIER)] },
});

/** The posts of every request to a reader of the question, and of a digest; and what breaks. */
export const seen = { readers: [] as string[][], digestReaders: [] as string[][] };
export const broken: { at: 'reader' | 'reconciler' | 'writer' | 'jev' | 'digest-reader' | null; during: ((what: string) => void | Promise<void>) | null } = { at: null, during: null };

const fakes: { chat?: Pipeline['llm']['chat']; decide?: Pipeline['llm']['decide'] } = {};

async function load() {
  ({ db, llm } = await loadPipeline());
  if (!buildOwn) throw new Error('This test did not say which routes it asks: call asks(build) at the top of the file (tests/helpers/refreshApp.ts).');
  app = await buildOwn();
  (await import('../../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  tg = await import('../../src/server/telegram.js');
  // The fakes themselves outlive a restart, so they are wrapped once.
  const chat = (fakes.chat ??= vi.mocked(llm.chat).getMockImplementation()!);
  const decide = (fakes.decide ??= vi.mocked(llm.decide).getMockImplementation()!);
  vi.mocked(llm.decide).mockImplementation(async (opts) => {
    await broken.during?.('jev');
    if (broken.at === 'jev') throw new Error('Jev broke on purpose');
    return decide(opts);
  });
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    if (opts.model === 'test/writer') {
      await broken.during?.('writer');
      if (broken.at === 'writer') throw new Error('the writer broke on purpose');
    }
    if (opts.system?.startsWith('You are the filtering editor')) {
      seen.digestReaders.push((JSON.parse(opts.user) as { posts: { text: string }[] }).posts.map((p) => p.text));
      await broken.during?.('digest-reader');
      if (broken.at === 'digest-reader') throw new Error('the reader broke on purpose');
    }
    if (opts.model.endsWith('/reconciler')) {
      await broken.during?.('reconciler');
      if (broken.at === 'reconciler') throw new Error('the reconciler broke on purpose');
      return { model: opts.model, usage, text: JSON.stringify({ sections: [{ title: '', statements: [{ text: 'A.', findings: [] }] }] }) };
    }
    if (opts.model.endsWith('/reader') && !opts.system?.startsWith('You are the filtering editor')) {
      const { posts } = JSON.parse(opts.user) as { posts: { post: number; text: string }[] };
      seen.readers.push(posts.map((p) => p.text));
      await broken.during?.('reader');
      if (broken.at === 'reader') throw new Error('the reader broke on purpose');
      const findings = posts.map((p) => ({ post: p.post, quote: p.text.slice(0, 20), translation: 'T', values: {} }));
      return { model: opts.model, usage, text: JSON.stringify({ findings }) };
    }
    return chat(opts);
  });
  const price = (id: string) => ({ id, name: id, promptPrice: 0.1, completionPrice: 0.2 });
  vi.mocked(llm.listModels).mockImplementation(async () => ({
    // The last is the second model of a scope check.
    chat: ['test/reader', 'test/reconciler', 'test/writer', 'test/filter', 'deepseek/deepseek-v4.1-flash-1214'].map(price),
    decisions: [price('typesafe/jev-1.14')],
  }) as never);
}
beforeAll(load);

/** The server as it starts again after being stopped: the same database, nothing in memory. */
export async function restart() {
  db.getDb().close();
  await app.close();
  vi.resetModules();
  await load();
  (await import('../../src/server/atStart.js')).failInterruptedRuns();
}

beforeEach(() => {
  setWorld(world());
  seen.readers = [];
  seen.digestReaders = [];
  broken.at = null;
  broken.during = null;
  vi.mocked(llm.chat).mockClear();
  vi.mocked(llm.decide).mockClear();
});

export const call = async <T = Record<string, unknown>>(method: 'GET' | 'POST', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T & { error?: string } };
};

let count = 0;
export async function newProject(): Promise<Project> {
  const res = await call<{ project: Project }>('POST', '/api/projects', {
    name: `Quay ${++count}`,
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'harbour life', coverage: ['the quay'], sections: ['What happened'], sourceNote: '', filterRules: [] },
    seeds: [{ tgId: '1', username: 'alpha', title: 'Alpha', participants: 50_000 }],
    settings: { depth: 1, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 5, maxSimilarPerChannel: 5, language: 'en' },
  });
  return res.body.project;
}

export async function walked(projectId = '') {
  const id = projectId || (await newProject()).id;
  const started = await call<{ runId: string }>('POST', `/api/projects/${id}/runs`, { thenRun: 'nothing' });
  const run = await waitForRun(db, started.body.runId);
  expect(run.status, run.error ?? '').toBe('done');
  return { projectId: id, collectionId: run.collectionId!, selectionId: run.selectionId! };
}

export async function asked(selectionId: string, more: object = {}) {
  const res = await call<{ runId: string; analysisId: string }>('POST', `/api/selections/${selectionId}/analyses`, {
    question: 'What is said about the harbour?',
    columns: [],
    ...more,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  const run = await waitForRun(db, res.body.runId);
  expect(run.status, run.error ?? '').toBe('done');
  return res.body.analysisId;
}

export async function settled(refreshId: string): Promise<RefreshView> {
  // Tries, not a time: some tests move the clock by days.
  for (let i = 0; i < 4000; i++) {
    const { body } = await call<RefreshView>('GET', `/api/refreshes/${refreshId}`);
    if (body.state !== 'running') return body;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error('the refresh did not finish');
}

export async function refresh(collectionId: string, choice: object = {}) {
  const res = await call<{ refreshId: string }>('POST', `/api/collections/${collectionId}/refresh`, choice);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return settled(res.body.refreshId);
}

export const madeOf = (view: RefreshView, kind: string) => view.steps.find((s) => s.result?.kind === kind)!.result!.id;
export const textsOf = (collectionId: string) => db.postsInReadingOrder(collectionId).map((p) => p.id).length;
export type Finding = { quote: string; number: number; excluded: unknown };
export const messages = async (analysisId: string) => ({
  analysis: (await call<{ analysis: { posts: number; postsRead: number } }>('GET', `/api/analyses/${analysisId}`)).body.analysis,
  findings: (await call<{ findings: Finding[] }>('GET', `/api/analyses/${analysisId}/findings`)).body.findings,
});

