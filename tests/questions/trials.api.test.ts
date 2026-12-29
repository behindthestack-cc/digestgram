import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from '../fixtures/bubble.js';
import { wholeWords } from '../helpers/wholeWords.js';
import type { TrialView } from '../../src/shared/trials.js';
import type { QuestionEstimate } from '../../src/shared/questionForm.js';
import { appOf, noCheck } from '../helpers/appOf.js';
import { MAX_DRAW } from '../../src/shared/trials.js';

/** A trial of a question on 20 posts (#110). The main seam is the HTTP API with a fake model gateway. */

fs.writeFileSync(
  process.env.CONFIG_PATH!,
  patchedConfig([
    ["readerModel: ''", 'readerModel: test/reader'],
    ['maxConcurrency: 4', 'maxConcurrency: 2'],
    ["reconcilerModel: ''", 'reconcilerModel: test/reconciler'],
  ]),
);

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let app: FastifyInstance;

type Request = Parameters<Pipeline['llm']['chat']>[0];
const MODELS = ['test/reader', 'test/other-reader', 'test/reconciler'];
let calls: Request[] = [];
/** Rejects a request whose user text holds it. */
let breaks: string | null = null;
/** Every reader's answer is longer than it may be. */
let tooLong = false;
/** Every answer about more posts than this is cut off, and every one about a post with this text. */
let cutOver: { posts: number; text: string } | null = null;
let during: (() => Promise<void>) | null = null;
/** Adds a finding that names a post the reader wasn't given. */
let strayPost = false;
/** Quotes that aren't word for word: one letter wrong in some, and only the case changed in the others. */
let slip = false;

const WORDS = 'harbour wall winter fisherman pier storm repair council boat tide ferry market bridge quay dredger lamp rope net crane'.split(' ');
/** Words that differ from post to post, so that none counts as a repost of another. */
const text = (n: number) =>
  `Statement ${n}: ${Array.from({ length: 25 }, (_, i) => WORDS[createHash('sha256').update(`${n}.${i}`).digest()[0]! % WORDS.length]).join(' ')}.`;
const posts = (from: number, count: number) => Array.from({ length: count }, (_, i) => ({ text: text(from + i), views: 1000 }));
const world: World = {
  channels: {
    alpha: channel('1', 'alpha', 'Alpha'),
    beta: channel('2', 'beta', 'Beta'),
    small: channel('3', 'small', 'Small'),
  },
  similar: { alpha: ['beta'], beta: [], small: [] },
  posts: { alpha: posts(0, 40), beta: posts(100, 30), small: posts(500, 12) },
};

const slipped = (t: string) => (Number(t.match(/Statement (\d+)/)![1]) % 3 === 1 ? t.replace('Statement', 'Statemant') : t.toUpperCase());

/** A post whose number is a multiple of three gives nothing. */
const silentNumber = (t: string) => Number(t.match(/Statement (\d+)/)![1]) % 3 === 0;

beforeAll(async () => {
  ({ db, llm, startRun } = await loadPipeline());
  const { registerRuns } = await import('../../src/server/api/runs.js');
  const { registerQuestions } = await import('../../src/server/questions/routes.js');
  const { registerQuestionForm } = await import('../../src/server/questions/formRoutes.js');
  const { registerTrials } = await import('../../src/server/questions/trialRoutes.js');
  const { registerSelections } = await import('../../src/server/selections/routes.js');
  const { registerDeletion } = await import('../../src/server/api/deletion.js');
  app = appOf(registerRuns, registerQuestions(noCheck), registerQuestionForm, registerTrials, registerSelections, registerDeletion);
  (await import('../../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  setWorld(world);
  vi.spyOn(llm, 'listModels').mockResolvedValue({
    chat: MODELS.map((id) => ({ id, name: id, contextLength: 100_000, promptPrice: 0.1, completionPrice: 0.4, description: '' })),
    decisions: [],
  });
  const fallback = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    if (!MODELS.includes(opts.model!)) return fallback(opts);
    calls.push(opts);
    await during?.();
    if (breaks && opts.user.includes(breaks)) throw new Error('no answer on purpose');
    const usage = { inputTokens: 100, outputTokens: 50, costUsd: 0.0001 };
    if (opts.model === 'test/reconciler') return { model: opts.model, usage, text: JSON.stringify({ sections: [] }) };
    if (tooLong) return { model: opts.model!, usage, text: '{"findings":[{"po', cutOff: { maxTokens: opts.maxTokens! } };
    const req = JSON.parse(opts.user) as { posts: { post: number; text: string }[] };
    if (cutOver && (req.posts.length > cutOver.posts || req.posts.some((p) => p.text === cutOver!.text))) {
      return { model: opts.model!, usage, text: '{"findings":[{"po', cutOff: { maxTokens: opts.maxTokens! } };
    }
    const findings = req.posts
      .filter((p) => !silentNumber(p.text))
      .map((p) => ({ post: p.post, quote: slip ? slipped(p.text) : wholeWords(p.text, 0, 40), translation: 'the wall', values: {} }));
    if (strayPost) findings.push({ post: 999, quote: 'Nobody wrote this.', translation: 'x', values: {} });
    return { model: opts.model, usage, text: JSON.stringify({ findings }) };
  });
});

beforeEach(() => {
  calls = [];
  breaks = null;
  tooLong = false;
  cutOver = null;
  during = null;
  strayPost = false;
  slip = false;
});

const call = async <T>(method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T & { error?: string } };
};

let count = 0;
async function walked(seed = 'alpha') {
  const project = db.createProject({
    name: `Harbour ${++count}`,
    brief: {
      description: 'd',
      answers: [],
      keywords: [],
      topicStatement: 'harbour life',
      coverage: ['walls'],
      sections: ['What happened'],
      sourceNote: '',
      filterRules: [],
    },
    seeds: [world.channels[seed]!].map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings: { depth: 2, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
  });
  const run = await waitForRun(db, (await startRun(project.id)).runId);
  expect(run.status, run.error ?? '').toBe('done');
  return { selectionId: run.selectionId!, projectId: project.id };
}

const view = async (trialId: string) => {
  const res = await call<{ trial: TrialView }>('GET', `/api/trials/${trialId}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.trial;
};

async function tryIt(selectionId: string, body: object = {}) {
  const res = await call<{ runId: string; trialId: string }>('POST', `/api/selections/${selectionId}/trials`, {
    question: 'Who speaks about the wall?',
    columns: [],
    draw: 1,
    ...body,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  const run = await waitForRun(db, res.body.runId);
  return { ...res.body, run, trial: await view(res.body.trialId) };
}

const requestPosts = (r: Request) => (JSON.parse(r.user) as { posts: { text: string }[] }).posts.map((p) => p.text);
const asked = () => calls.filter((c) => c.model === 'test/reader').flatMap(requestPosts).sort();
/** What of a request says what is asked, and not the gateway's own settings. */
const shape = ({ model, system, user, temperature, maxTokens, reasoningEffort }: Request) =>
  JSON.stringify({ model, system, user, temperature, maxTokens, reasoningEffort });

describe('a trial', () => {
  let selectionId: string;
  let projectId: string;
  beforeAll(async () => {
    ({ selectionId, projectId } = await walked());
  });

  it('reads 20 posts, asks no reconciler and shows the rows and the posts that gave nothing', async () => {
    const { run, trial } = await tryIt(selectionId);
    expect(run.status, run.error ?? '').toBe('done');
    expect(run.kind).toBe('trial');
    expect(calls.filter((c) => c.model === 'test/reconciler')).toEqual([]);
    expect(asked()).toHaveLength(20);
    expect(trial).toMatchObject({ status: 'done', draw: 1, selectionPosts: 70, posts: 20, postsRead: 20, unread: [] });
    const silent = asked().filter(silentNumber);
    expect(trial.silent.map((p) => p.text).sort()).toEqual(silent);
    expect(trial.silent[0]).toMatchObject({ channel: expect.stringMatching(/Alpha|Beta/), date: expect.any(Number) });
    expect(trial.findings).toHaveLength(20 - silent.length);
    expect(trial.findings[0]).toMatchObject({ number: 1, verified: true, channel: expect.any(String), url: expect.stringContaining('t.me') });
    expect(trial.postsWithFindings).toBe(20 - silent.length);
    expect(trial.costUsd).toBe(run.stats.cost.totalUsd);
    expect(run.stats.cost.totalUsd).toBeGreaterThan(0);
  });

  it('reads the same posts for the same number and others for another', async () => {
    const first = (await tryIt(selectionId, { draw: 7 }), asked());
    calls = [];
    const again = (await tryIt(selectionId, { draw: 7 }), asked());
    expect(again).toEqual(first);
    calls = [];
    const { trial } = await tryIt(selectionId, { draw: 8 });
    expect(asked()).not.toEqual(first);
    expect(trial.draw).toBe(8);
    // "20 others" are others.
    const shown = asked();
    calls = [];
    await tryIt(selectionId, { draw: trial.others });
    expect(asked().filter((t) => shown.includes(t))).toEqual([]);
  });

  it('asks for a post exactly what a full run whose part holds it asks', async () => {
    // One post a part, so that every part of the trial is a part of the full run.
    const body = { question: 'Who speaks about the wall?', columns: [{ name: 'Who' }], partChars: 1, instructions: { reader: 'Read closely.' }, language: 'ru', models: { reader: 'test/other-reader' } };
    await tryIt(selectionId, body);
    const ofTrial = calls.map(shape);
    calls = [];
    const full = await call<{ runId: string }>('POST', `/api/selections/${selectionId}/analyses`, body);
    await waitForRun(db, full.body.runId);
    const ofFull = new Set(calls.filter((c) => c.model === 'test/other-reader').map(shape));
    expect(ofTrial).toHaveLength(20);
    expect(ofTrial.filter((r) => !ofFull.has(r))).toEqual([]);
  });

  it('asks and shows exactly what a full run does when it reads the whole selection', async () => {
    const small = await walked('small');
    calls = []; // The run's digest has readers of its own (#105).
    strayPost = true;
    slip = true;
    const { trial } = await tryIt(small.selectionId);
    expect(trial).toMatchObject({ selectionPosts: 12, posts: 12 });
    const ofTrial = calls.map(shape);
    calls = [];
    const full = await call<{ runId: string; analysisId: string }>('POST', `/api/selections/${small.selectionId}/analyses`, {
      question: 'Who speaks about the wall?',
      columns: [],
    });
    await waitForRun(db, full.body.runId);
    expect(calls.filter((c) => c.model === 'test/reader').map(shape)).toEqual(ofTrial);

    // And shows what a full run shows: quotes in another form or wording and posts that weren't given included.
    const { findings } = (await call<{ findings: TrialView['findings'] }>('GET', `/api/analyses/${full.body.analysisId}/findings`)).body;
    expect(new Set(findings.map((f) => f.reason))).toEqual(new Set([null, 'wording_differs', 'not_in_part']));
    expect(findings.filter((f) => f.readerQuote !== null && f.verified).length).toBeGreaterThan(0);
    expect(trial.findings.map((f) => ({ ...f, id: 0 }))).toEqual(findings.map((f) => ({ ...f, id: 0 })));
  });

  it('is in no list of analyses, but its run and cost are the project’s', async () => {
    const own = await walked();
    const before = (await call<{ selection: { runId: string } }>('GET', `/api/selections/${own.selectionId}`)).body.selection;
    const { runId, run } = await tryIt(own.selectionId);
    for (const url of [`/api/selections/${own.selectionId}/analyses`, `/api/projects/${own.projectId}/analyses`]) {
      expect((await call<{ analyses: unknown[] }>('GET', url)).body.analyses).toEqual([]);
    }
    expect((await call<{ selection: { runId: string } }>('GET', `/api/selections/${own.selectionId}`)).body.selection).toEqual(before);
    const listed = (await call<{ runs: { id: string; kind: string; stats: { cost: { totalUsd: number } } }[] }>('GET', `/api/runs?projectId=${own.projectId}`)).body.runs;
    expect(listed.find((r) => r.id === runId)).toMatchObject({ kind: 'trial', stats: { cost: { totalUsd: run.stats.cost.totalUsd } } });
    expect(db.getDb().prepare("SELECT count(*) AS n FROM analyses WHERE selection_id = ? AND kind <> 'digest'").get(own.selectionId)).toEqual({ n: 0 });
  });

  it('says of posts whose part failed that they weren’t read, not that they gave nothing', async () => {
    breaks = 'Statement ';
    const failed = await tryIt(selectionId, { partChars: 1 });
    expect(failed.run.status).toBe('failed');
    expect(failed.trial).toMatchObject({ status: 'failed', postsRead: 0, silent: [] });
    expect(failed.trial.unread.reduce((n, u) => n + u.posts, 0)).toBe(20);
    expect(failed.trial.error).toMatch(/no part|No part/);

    calls = [];
    breaks = null;
    await tryIt(selectionId, { draw: 3, partChars: 1 });
    breaks = asked()[0]!;
    const half = await tryIt(selectionId, { draw: 3, partChars: 1 });
    expect(half.trial).toMatchObject({ status: 'done', postsRead: 19 });
    expect(half.trial.unread).toEqual([{ posts: 1, why: expect.stringContaining('no answer on purpose') }]);
    expect(half.trial.silent.map((p) => p.text)).not.toContain(breaks);
    expect(half.trial.silent.length + half.trial.findings.length).toBe(19);
  });

  it('keeps apart a finding of a post the reader wasn’t given', async () => {
    strayPost = true;
    const { trial } = await tryIt(selectionId);
    expect(trial.findings.filter((f) => f.postId === null)).toEqual([expect.objectContaining({ verified: false, reason: 'not_in_part', channel: null })]);
    expect(trial.postsWithFindings + trial.silent.length).toBe(20);
    expect(trial.findings).toHaveLength(trial.postsWithFindings + 1);
  });

  it('says of an answer that broke off what a full run says', async () => {
    tooLong = true;
    const { trial } = await tryIt(selectionId);
    expect(trial.unread).toEqual([{ posts: 20, why: 'The reader’s answer was too long and broke off.' }]);
  });

  it('counts the posts of a part that was halved as read where their half was, and shows what they gave', async () => {
    await tryIt(selectionId, { draw: 4 });
    const loud = calls.flatMap(requestPosts).find((t) => !silentNumber(t))!;
    cutOver = { posts: 5, text: loud };
    const { trial, run } = await tryIt(selectionId, { draw: 4 });
    expect(run.status).toBe('done');
    expect(trial.postsRead).toBeGreaterThan(0);
    expect(trial.unread).toEqual([{ posts: 20 - trial.postsRead, why: 'The reader’s answer was too long and broke off.' }]);
    expect(trial.postsWithFindings + trial.silent.length).toBe(trial.postsRead);
    expect(trial.findings).toHaveLength(trial.postsWithFindings);
    expect(trial.findings.length).toBeGreaterThan(0);
  });

  it('keeps what a half gave when it is cancelled before the other', async () => {
    cutOver = { posts: 10, text: '' };
    let runId = '';
    during = async () => {
      if (calls.length === 2) await call('POST', `/api/runs/${runId}/cancel`);
    };
    const res = await call<{ runId: string; trialId: string }>('POST', `/api/selections/${selectionId}/trials`, { question: 'q', draw: 1 });
    runId = res.body.runId;
    expect((await waitForRun(db, runId)).status).toBe('cancelled');
    const trial = await view(res.body.trialId);
    expect(trial.postsRead).toBeGreaterThan(0);
    expect(trial.findings.length + trial.silent.length).toBe(trial.postsRead);
    expect(trial.unread).toEqual([{ posts: 20 - trial.postsRead, why: 'The trial was cancelled before their turn came.' }]);
  });

  it('says of the posts whose turn hadn’t come that the server stopped', async () => {
    const { trialId, runId } = await tryIt(selectionId, { partChars: 1 });
    // What a stopped server leaves: a run that says it runs, and parts nobody reached.
    const d = db.getDb();
    const parts = JSON.parse((d.prepare('SELECT parts_json FROM trials WHERE id = ?').get(trialId) as { parts_json: string }).parts_json) as object[];
    const left = parts.map((p, i) => (i < 5 ? p : { ...p, state: 'not_reached', error: null, rows: [] }));
    d.prepare('UPDATE trials SET parts_json = ? WHERE id = ?').run(JSON.stringify(left), trialId);
    d.prepare("UPDATE runs SET status = 'running' WHERE id = ?").run(runId);
    (await import('../../src/server/atStart.js')).failInterruptedRuns();
    expect(await view(trialId)).toMatchObject({
      status: 'failed',
      postsRead: 5,
      unread: [{ posts: 15, why: 'The server stopped during this run.' }],
    });
  });

  it('keeps its selection from being deleted while it runs', async () => {
    let gone: { inUse: unknown; status: number } | null = null;
    during = async () => {
      if (gone) return;
      const { inUse, token } = (await call<{ inUse: unknown; token: string }>('GET', `/api/selections/${selectionId}/deletion`)).body;
      gone = { inUse, status: 0 };
      gone.status = (await call('DELETE', `/api/selections/${selectionId}`, { token })).status;
    };
    const { runId, trial } = await tryIt(selectionId);
    expect(gone).toEqual({ inUse: { runId, kind: 'trial' }, status: 409 });
    expect(trial.postsRead).toBe(20);
  });

  it('runs beside another trial and a full run, each with its own question', async () => {
    const start = (path: string, question: string, draw?: number) =>
      call<{ runId: string; trialId: string }>('POST', `/api/selections/${selectionId}/${path}`, { question, ...(draw === undefined ? {} : { draw }) });
    const started = await Promise.all([start('trials', 'First?', 1), start('trials', 'Second?', 2), start('analyses', 'All?')]);
    const runs = await Promise.all(started.map(({ body }) => waitForRun(db, body.runId)));
    expect(runs.map((r) => r.kind)).toEqual(['trial', 'trial', 'question']);
    const questions = calls.filter((c) => c.model === 'test/reader').map((c) => (JSON.parse(c.user) as { question: string }).question);
    expect(new Set(questions)).toEqual(new Set(['First?', 'Second?', 'All?']));
    expect((await view(started[0]!.body.trialId)).draw).toBe(1);
    expect((await view(started[1]!.body.trialId)).draw).toBe(2);
  });

  it('keeps the rows that came when it is cancelled halfway, and says how many posts were read', async () => {
    let runId = '';
    during = async () => {
      if (calls.length === 3) await call('POST', `/api/runs/${runId}/cancel`);
    };
    const res = await call<{ runId: string; trialId: string }>('POST', `/api/selections/${selectionId}/trials`, { question: 'q', draw: 1, partChars: 1 });
    runId = res.body.runId;
    expect((await waitForRun(db, runId)).status).toBe('cancelled');
    const trial = await view(res.body.trialId);
    expect(trial.status).toBe('cancelled');
    expect(trial.postsRead).toBeGreaterThan(0);
    expect(trial.postsRead).toBeLessThan(20);
    expect(trial.findings.length + trial.silent.length).toBe(trial.postsRead);
    expect(trial.unread.reduce((n, u) => n + u.posts, 0)).toBe(20 - trial.postsRead);
  });

  it('keeps only the last ten of a selection', async () => {
    const own = await walked('small');
    const ids: string[] = [];
    for (let i = 0; i < 12; i++) ids.push((await tryIt(own.selectionId)).trialId);
    const statuses = await Promise.all(ids.map(async (id) => (await call('GET', `/api/trials/${id}`)).status));
    expect(statuses).toEqual([404, 404, ...Array(10).fill(200)]);
  });

  it('goes with its selection, which the list of the deletion says, and its run stays', async () => {
    const own = await walked('small');
    const { trialId, runId } = await tryIt(own.selectionId);
    const gone = (await call<{ list: { trials?: number }; token: string }>('GET', `/api/selections/${own.selectionId}/deletion`)).body;
    expect(gone.list.trials).toBe(1);
    expect((await call('DELETE', `/api/selections/${own.selectionId}`, { token: gone.token })).status).toBe(200);
    expect((await call('GET', `/api/trials/${trialId}`)).status).toBe(404);
    const run = (await call<{ run: { selectionId: string | null; deleted: string[] } }>('GET', `/api/runs/${runId}`)).body.run;
    expect(run).toMatchObject({ selectionId: null });
  });

  it('refuses a selection without a post to read, and a number that is none', async () => {
    const own = await walked('small');
    const bad = await call('POST', `/api/selections/${own.selectionId}/trials`, { question: 'q', draw: -1 });
    expect(bad.status).toBe(400);
    expect((await call('POST', `/api/selections/nope/trials`, { question: 'q', draw: 1 })).status).toBe(404);
    db.getDb().prepare('DELETE FROM selection_posts WHERE selection_id = ?').run(own.selectionId);
    const none = await call('POST', `/api/selections/${own.selectionId}/trials`, { question: 'q', draw: 1 });
    expect(none.body.error).toMatch(/nothing to read/);
  });

  it('takes the largest number of a draw', async () => {
    const own = await walked('small');
    const res = await call('POST', `/api/selections/${own.selectionId}/question-estimate`, { question: 'q', columns: [], draw: MAX_DRAW });
    expect(res.status).toBe(200);
  });

  it('counts the typed text in the estimates of a form that is being typed in', async () => {
    const own = await walked();
    const estimate = async (body: object) =>
      (await call<{ estimate: QuestionEstimate }>('POST', `/api/selections/${own.selectionId}/question-estimate`, { columns: [], draw: 1, ...body })).body.estimate;
    const short = await estimate({ question: 'Who?', columns: [{ name: 'Who', description: '' }] });
    const long = 'Who speaks about the old harbour wall and what do they say about the winter? '.repeat(20);
    const typed = await estimate({ question: long, columns: [{ name: 'Who', description: 'The group that speaks, as the post names it. '.repeat(5) }] });
    expect(typed.costUsd!).toBeGreaterThan(short.costUsd!);
    expect(typed.trial!.costUsd!).toBeGreaterThan(short.trial!.costUsd!);

    const { estimateOf } = await import('../../src/server/questions/estimate.js');
    const { snapshotFor } = await import('../../src/server/questions/snapshotFor.js');
    const { readerPosts } = await import('../../src/server/readers/split.js');
    const asked = { question: long, columns: [{ name: 'Who', description: 'The group that speaks, as the post names it. '.repeat(5), type: 'text' as const, values: [] }] };
    const afresh = estimateOf(snapshotFor(asked, db.getProject(own.projectId)!, own.selectionId), readerPosts(db.listPosts(own.selectionId, { stage: 'jev' })), {
      reader: { prompt: 0.1, completion: 0.4 },
      reconciler: { prompt: 0.1, completion: 0.4 },
    });
    expect(Math.abs(typed.costUsd! - afresh.costUsd!) / afresh.costUsd!).toBeLessThan(0.01);
  });

  it('says what it costs beforehand, from the same estimate, without a written answer', async () => {
    const res = await call<{ estimate: QuestionEstimate }>('POST', `/api/selections/${selectionId}/question-estimate`, {
      question: 'Who speaks about the wall?',
      columns: [],
      draw: 1,
    });
    const { trial, costUsd } = res.body.estimate;
    expect(trial).toMatchObject({ posts: 20, costUsd: expect.any(Number) });
    expect(trial!.costUsd!).toBeGreaterThan(0);
    expect(trial!.costUsd!).toBeLessThan(costUsd!);
    const { run } = await tryIt(selectionId);
    expect(run.stats.estimate).toMatchObject({ posts: 20, costUsd: trial!.costUsd });
  });

  it('narrows the range of the same question to what it found, and of no other question', async () => {
    const own = await walked();
    const estimate = async (question: string) =>
      (await call<{ estimate: QuestionEstimate }>('POST', `/api/selections/${own.selectionId}/question-estimate`, { question, columns: [], draw: 1 })).body.estimate;
    const before = await estimate('Who speaks about the wall?');
    expect(before).toMatchObject({ fromTrial: false, assumedFindings: 49, assumedFindingsHigh: 245 });

    const { trial } = await tryIt(own.selectionId);
    const after = await estimate('Who speaks about the wall?');
    const each = trial.findings.length / trial.postsRead;
    expect(after).toMatchObject({ fromTrial: true, assumedFindings: Math.round(70 * each * 0.75), assumedFindingsHigh: Math.round(70 * each * 1.35) });
    expect(after.costHighUsd! - after.costUsd!).toBeLessThan(before.costHighUsd! - before.costUsd!);
    expect(await estimate('Who speaks about the pier?')).toMatchObject({ fromTrial: false });
  });

  it('says of no post why it wasn’t read while its turn is still to come', async () => {
    const own = await walked();
    let free = () => {};
    const held = new Promise<void>((go) => (free = go));
    during = () => held;
    const res = await call<{ runId: string; trialId: string }>('POST', `/api/selections/${own.selectionId}/trials`, { question: 'q', draw: 1 });
    const running = await view(res.body.trialId);
    free();
    await waitForRun(db, res.body.runId);
    expect(running).toMatchObject({ status: 'running', postsRead: 0, unread: [] });
  });

  it('narrows nothing by a trial whose model reported no tokens', async () => {
    const own = await walked();
    const { runId } = await tryIt(own.selectionId);
    db.getDb().prepare("UPDATE runs SET stats_json = json_set(stats_json, '$.cost.chatOutputTokens', 0) WHERE id = ?").run(runId);
    const res = await call<{ estimate: QuestionEstimate }>('POST', `/api/selections/${own.selectionId}/question-estimate`, { question: 'Who speaks about the wall?', columns: [], draw: 1 });
    expect(res.body.estimate.fromTrial).toBe(false);
  });

  it('takes the tokens for a post from the posts that were asked about, also after a cancel', async () => {
    const own = await walked();
    calls = [];
    let runId = '';
    during = async () => {
      if (calls.filter((c) => c.model === 'test/reader').length === 8) await call('POST', `/api/runs/${runId}/cancel`);
    };
    const res = await call<{ runId: string }>('POST', `/api/selections/${own.selectionId}/trials`, { question: 'q', columns: [], draw: 1, partChars: 1 });
    runId = res.body.runId;
    expect((await waitForRun(db, runId)).status).toBe('cancelled');
    const { measuredByTrial } = await import('../../src/server/questions/fromTrial.js');
    const { parseQuestionSnapshot } = await import('../../src/server/snapshot.js');
    const { snapshot } = db.getDb().prepare('SELECT snapshot FROM trials WHERE run_id = ?').get(runId) as { snapshot: string };
    // Every request is about one post and is charged 50 tokens.
    expect(measuredByTrial(own.selectionId, parseQuestionSnapshot(snapshot))).toMatchObject({ outputTokensPerPost: 50 });
  });
});
