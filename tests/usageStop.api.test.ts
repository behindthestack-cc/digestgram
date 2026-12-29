import fs from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from './fixtures/bubble.js';
import { appOf } from './helpers/appOf.js';
import { ANY_ANSWER, claudeStandIn } from './helpers/claudeStandIn.js';
import { utcTime } from '../src/shared/snapshotWords.js';
import type { Continuation } from '../src/shared/continuation.js';
import type { UsageStop } from '../src/shared/types.js';

/**
 * The usage stop and paid extra usage (#180), over the HTTP API with the real gateway: the stand-in answers for
 * Claude Code, a stub of `fetch` for OpenRouter’s lists, and Jev is the fake of the walks.
 */

fs.writeFileSync(
  process.env.CONFIG_PATH!,
  patchedConfig([
    ["readerModel: ''", 'readerModel: test/reader'],
    ["reconcilerModel: ''", 'reconcilerModel: test/reconciler'],
    ['partChars: 12000', 'partChars: 100'],
    ['maxConcurrency: 4', 'maxConcurrency: 1'],
  ]),
);

const claude = claudeStandIn();
afterAll(() => claude.remove());

let db: Pipeline['db'];
let app: FastifyInstance;
/** What OpenRouter was asked to write. Jev is faked above `fetch`. */
let posted: string[] = [];

const post = (text: string) => ({ text, views: 1000 });
const world: World = {
  channels: { alpha: channel('1', 'alpha', 'Alpha') },
  similar: { alpha: [] },
  posts: {
    alpha: [
      post('The harbour council said the new quay opens in spring for every boat in the town.'),
      post('Fishers ask that the northern gate stay open through the winter, as it did before.'),
      post('The old pier will be closed for repairs from Monday until the end of the month.'),
    ],
  },
};

const RESETS = 1900000000;
const PAST = 1000000000;
/** Every answer with this share of the week used, from the first request on. */
const at = (weekUsed: number, rest: object = {}) => claude.play({ answers: [{ fixture: 'warning', text: ANY_ANSWER, weekUsed, ...rest }] });

beforeAll(async () => {
  ({ db } = await loadPipeline());
  const llm = await import('../src/server/llm.js');
  const actual = await vi.importActual<typeof llm>('../src/server/llm.js');
  vi.mocked(llm.chat).mockImplementation(actual.chat);
  const { registerSetup } = await import('../src/server/api/setup.js');
  const { registerChatModels } = await import('../src/server/api/chatModels.js');
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerRuns } = await import('../src/server/api/runs.js');
  const { registerAnalyses } = await import('../src/server/analyses/routes.js');
  const { registerDigests } = await import('../src/server/analyses/digestRoutes.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerMissingParts } = await import('../src/server/questions/missingRoutes.js');
  const { registerPrompts } = await import('../src/server/api/prompts.js');
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  const { registerFindings } = await import('../src/server/questions/findingRoutes.js');
  const { registerTrials } = await import('../src/server/questions/trialRoutes.js');
  const { checkForRun } = await import('../src/server/scopeCheck/attach.js');
  app = appOf(registerSetup, registerChatModels, registerProjects, registerStartRun, registerRuns, registerNewSelection, registerAnalyses, registerDigests, registerQuestions(checkForRun), registerMissingParts, registerPrompts, registerFindings, registerTrials);
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  setWorld(world);
  vi.stubGlobal('fetch', async (_url: unknown, init?: RequestInit) => {
    if (init?.method === 'POST') posted.push(String(init.body));
    return new Response(JSON.stringify({ data: [] }));
  });
});
afterAll(async () => {
  await app.close();
  vi.unstubAllGlobals();
});

const call = async <T = any>(method: 'GET' | 'POST', url: string, payload?: object) => {
  const res = await app.inject({ method, url, ...(payload ? { payload } : {}) });
  return { status: res.statusCode, body: res.json() as T & { error?: string } };
};
const usageStop = async (patch?: object) => (await call<UsageStop>(patch ? 'POST' : 'GET', '/api/settings/usage-stop', patch)).body;
const test = () => call('POST', '/api/setup/claude-code/test');

beforeEach(async () => {
  posted = [];
  // As on a new install.
  for (const key of ['config:usage.stop', 'config:usage.stopPercent']) db.setSetting(key, null);
  (await import('../src/server/models/usageStop.js')).clearUsage();
  (await import('../src/server/appSettings.js')).switchChatModels(true);
});

const newProject = () =>
  db.createProject({
    name: 'Harbour',
    brief: { description: 'harbour', answers: [], keywords: [], topicStatement: 'The harbour.' },
    seeds: [{ tgId: '1', username: 'alpha', title: 'Alpha', participants: 50_000 }],
    settings: { depth: 0, lookbackHours: 720, postsPerChannel: 50, maxChannelsTotal: 10, maxSimilarPerChannel: 5, language: 'en' },
  });

/** A walk with its selection and nothing after it, which asks Jev alone. */
async function walked() {
  const project = newProject();
  const started = await call<{ runId: string }>('POST', `/api/projects/${project.id}/runs`, { thenRun: 'nothing' });
  const run = await waitForRun(db, started.body.runId);
  expect(run.status, run.error ?? '').toBe('done');
  return { projectId: project.id, selectionId: db.getDb().prepare('SELECT selection_id id FROM runs WHERE id = ?').get(run.id)!.id as string };
}
const ask = (selectionId: string) => call<{ runId: string; analysisId: string }>('POST', `/api/selections/${selectionId}/analyses`, { question: 'What is said about the harbour?', columns: [] });
const digest = (selectionId: string) => call<{ runId: string }>('POST', `/api/selections/${selectionId}/digests`);
const ended = (runId: string) => waitForRun(db, runId);
const continuation = (runId: string) => call<Continuation>('GET', `/api/runs/${runId}/continue`);

describe('the usage stop in the settings', () => {
  it('is on at 80% until it is changed, and knows no share before an answer said one', async () => {
    const fresh = await usageStop();
    expect(fresh).toEqual({ on: true, percent: 80, used: null, resetsAt: null, reachedUntil: null, atOnce: 1 });
    expect(await usageStop({ on: false })).toMatchObject({ on: false, percent: 80 });
    expect(await usageStop({ percent: 90 })).toMatchObject({ on: false, percent: 90 });
    expect((await call('POST', '/api/settings/usage-stop', { percent: 0 })).status).toBe(400);
    expect((await call('POST', '/api/settings/usage-stop', { percent: 101 })).status).toBe(400);
  });
});

describe('a job while the Claude subscription is used up', () => {
  it('asks no further part of a question once the share passes the stop, and reads them later', async () => {
    const { selectionId } = await walked();
    at(0.9);
    const started = await ask(selectionId);
    expect(started.status, JSON.stringify(started.body)).toBe(202);
    const run = await ended(started.body.runId);
    expect(claude.asked()).toHaveLength(1);
    expect(run.error).toContain('usage stop');
    expect(run.error).toContain('2030-03-17 17:46 UTC');
    expect(run.stats.reading).toMatchObject({ postsRead: 1 });
    expect(posted).toEqual([]);

    await usageStop({ on: false });
    at(0.9);
    const later = await call<{ runId: string }>('POST', `/api/analyses/${started.body.analysisId}/missing-parts`);
    const read = await ended(later.body.runId);
    expect(read.stats.reading).toMatchObject({ postsRead: 2 });
  });

  it('asks no further reader of a digest, offers to continue it, and refuses that while the stop holds', async () => {
    const { selectionId } = await walked();
    at(0.9);
    const first = await ended((await digest(selectionId)).body.runId);
    expect(claude.asked()).toHaveLength(1);
    expect(first).toMatchObject({ status: 'failed', stats: { stopped: true } });
    expect(first.error).toContain('usage stop');
    expect((await continuation(first.id)).body).toHaveProperty('costUsd');

    claude.play({});
    const refused = await call('POST', `/api/runs/${first.id}/continue`);
    expect(refused.status).toBe(400);
    expect(refused.body.error).toContain('usage stop');
    expect(refused.body.error).toContain('2030-03-17 17:46 UTC');
    expect(claude.calls()).toEqual([]);
    expect((await continuation(first.id)).body).toHaveProperty('costUsd');

    await usageStop({ on: false });
    at(0.9);
    const next = await ended((await call<{ runId: string }>('POST', `/api/runs/${first.id}/continue`)).body.runId);
    expect(next.status, next.error ?? '').toBe('done');
  });

  it.each([
    ['weekly', 'weekly usage limit', '2030-03-17 17:46 UTC'],
    ['fivehour', '5-hour usage limit', '2030-03-13 02:40 UTC'],
  ])('says the reached limit (%s) with its reset time, never asks OpenRouter, and holds starts until then', async (fixture, words, until) => {
    const { selectionId } = await walked();
    await usageStop({ on: false });
    claude.play({ answers: [{ fixture }] });
    const run = await ended((await digest(selectionId)).body.runId);
    expect(run.error).toContain(words);
    expect(run.error).toContain(until);
    expect(posted).toEqual([]);
    expect(utcTime((await usageStop()).reachedUntil!)).toBe(until);
    expect((await continuation(run.id)).body).toHaveProperty('costUsd');

    claude.play({});
    for (const refused of [await ask(selectionId), await digest(selectionId)]) {
      expect(refused.status).toBe(400);
      expect(refused.body.error).toContain(words);
      expect(refused.body.error).toContain(until);
    }
    expect(claude.calls()).toEqual([]);

    // A user who changed their plan says so with the test of the connection.
    claude.play({});
    await test();
    const again = await digest(selectionId);
    expect(again.status).toBe(202);
    // Waited for, so that it asks nothing while the next test runs.
    await ended(again.body.runId);
  });

  it('keeps the answer that was paid as extra usage and asks nothing more, also with the stop turned off', async () => {
    const { selectionId } = await walked();
    await usageStop({ on: false });
    claude.play({ answers: [{ fixture: 'overage', text: ANY_ANSWER }] });
    const started = await ask(selectionId);
    const run = await ended(started.body.runId);
    expect(claude.asked()).toHaveLength(1);
    expect(run.stats.reading).toMatchObject({ postsRead: 1 });
    expect(run.error).toContain('extra usage');
    // One request at a time is set above.
    expect((await ask(selectionId)).body.error).toMatch(/extra usage.*at most 1, may still be paid/);
    // The test of the connection that is paid as extra usage clears nothing.
    claude.play({ answers: [{ fixture: 'overage' }] });
    await test();
    expect((await ask(selectionId)).status).toBe(400);

    claude.play({});
    await test();
    claude.play({ answers: [{ fixture: 'overage', text: ANY_ANSWER }] });
    const stopped = await ended((await digest(selectionId)).body.runId);
    expect(claude.asked()).toHaveLength(1);
    expect(stopped).toMatchObject({ status: 'failed', error: expect.stringContaining('extra usage'), stats: { stopped: true, reading: { postsRead: 1 } } });
    expect((await continuation(stopped.id)).body).toHaveProperty('costUsd');
  });
});

/** An answer whose findings quote the posts, so that writing the answer again would ask a model. */
const FINDINGS = JSON.stringify({
  ...JSON.parse(ANY_ANSWER),
  findings: [1, 2, 3].flatMap((n) => ['new quay opens', 'northern gate stay open', 'old pier will be closed'].map((quote) => ({ post: n, quote, translation: 'T', values: {} }))),
});

describe('the other starts that only a chat model serves', () => {
  it('are refused with the reason while the stop holds', async () => {
    const { selectionId } = await walked();
    at(0.1, { text: FINDINGS });
    const whole = await ask(selectionId);
    expect((await ended(whole.body.runId)).status).toBe('done');
    at(0.9, { text: FINDINGS });
    const cut = await ask(selectionId);
    await ended(cut.body.runId);

    claude.play({});
    const question = { question: 'What is said about the harbour?', columns: [] };
    for (const [url, body] of [
      [`/api/analyses/${whole.body.analysisId}/rewrite`, {}],
      [`/api/analyses/${cut.body.analysisId}/missing-parts`, {}],
      [`/api/analyses/${cut.body.analysisId}/answer`, {}],
      [`/api/selections/${selectionId}/trials`, { ...question, draw: 1 }],
    ] as const) {
      const refused = await call('POST', url, body);
      expect([url, refused.status, refused.body.error]).toEqual([url, 400, expect.stringContaining('usage stop')]);
    }
    expect(claude.calls()).toEqual([]);
  });
});

describe('work that needs no chat model while the subscription is used up', () => {
  const hold = async () => {
    at(0.9);
    await test();
    claude.play({});
  };

  it('walks and selects', async () => {
    await hold();
    const { selectionId } = await walked();
    const made = await call('POST', `/api/selections/${selectionId}/selections`, {});
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
    expect(claude.calls()).toEqual([]);
  });

  it.each([
    ['the digest, and offers to continue it', 'digest', 'failed'],
    ['a prompt, and says why it couldn’t be asked', 'prompt', 'failed'],
  ])('walks and selects on “Run now” with %s', async (_name, then, status) => {
    await hold();
    const project = newProject();
    const prompt = await call<{ prompt: { id: string } }>('POST', '/api/prompts', { name: `Harbour ${project.id}`, values: { question: 'What is said about the harbour?', columns: [] } });
    const started = await call<{ runId: string }>('POST', `/api/projects/${project.id}/runs`, { thenRun: then === 'digest' ? 'digest' : prompt.body.prompt.id });
    const run = await ended(started.body.runId);
    expect(run.status).toBe(status);
    expect(run.error).toContain('usage stop');
    expect(run.stats.funnel.postsAfterJev).toBe(3);
    expect(claude.asked()).toEqual([]);
    if (then === 'digest') expect(run.stats.stopped).toBe(true);
    else expect(run.error).toContain('couldn’t be asked');
  });
});

// Last, because a restart forgets the modules that the app above was built from.
describe('the share of the week that was said last', () => {
  it.each([
    ['is still there after a restart', RESETS, { used: 0.42, resetsAt: RESETS }],
    ['counts no longer after its reset time', PAST, { used: null, resetsAt: null }],
  ])('keeps the share of the last answer, which %s', async (_name, resetsAt, shown) => {
    claude.play({ answers: [{ fixture: 'haiku', resetsAt }] });
    await test();
    expect(await usageStop()).toMatchObject(shown);
    vi.resetModules();
    const restarted = await import('../src/server/models/usageStop.js');
    expect(restarted.usageStopView()).toMatchObject(shown);
  });
});
