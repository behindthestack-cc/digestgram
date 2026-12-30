import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { CostRange } from '../../src/shared/questionForm.js';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from '../fixtures/bubble.js';
import { staged, writes } from '../fixtures/staged.js';
import type { AnalysisView, FindingView } from '../../src/shared/questions.js';
import { wholeWords } from '../helpers/wholeWords.js';
import { claudeStandIn } from '../helpers/claudeStandIn.js';
import { CLAUDE_PROBLEMS } from '../../src/shared/claudeWords.js';
import { appOf, noCheck } from '../helpers/appOf.js';

/**
 * Reading the missing parts of a question (#109), through the HTTP API with a fake model gateway:
 * what is asked, what is paid once, and that the table ends as if nothing had failed.
 */

fs.writeFileSync(
  process.env.CONFIG_PATH!,
  patchedConfig([
    ["readerModel: ''", 'readerModel: test/reader'],
    ["reconcilerModel: ''", 'reconcilerModel: test/reconciler'],
    ['partChars: 12000', 'partChars: 900'],
    ['maxConcurrency: 4', 'maxConcurrency: 2'],
  ]),
);

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let app: FastifyInstance;

const usage = { inputTokens: 1000, outputTokens: 300, costUsd: 0.001 };
type Asked = Record<string, any>;
const bodyOf = (user: string): Asked => JSON.parse(user.split('\n\nYour previous answer was rejected')[0]!);

let reader: (req: Asked, maxTokens: number) => unknown;
let reconciler: (req: Asked) => unknown;
let readerCalls: Asked[] = [];
let reconcilerCalls: Asked[] = [];
/** The requests to a model, as the id each was made with. */
let models: string[] = [];
/** Every post of a reader's request that was answered well, by text. */
let read: string[] = [];

/** One finding for each post, and a second for every third, so that numbers move when parts are missing. */
const goodReader = (req: Asked) => ({
  findings: req.posts.flatMap((p: Asked) => {
    const first = { post: p.post, quote: wholeWords(p.text, 0, 20), translation: `tr ${p.text.slice(0, 20)}`, values: {} };
    return p.text.length % 3 === 0 ? [first, { ...first, quote: wholeWords(p.text, 10, 40) }] : [first];
  }),
});
const goodReconciler = (req: Asked) => ({
  sections: [{ title: 'Positions', statements: [{ text: 'They are for it.', findings: (req.findings ?? []).map((f: Asked) => f.finding) }] }],
  groups: [],
  names: [],
});
const cutOff = (maxTokens: number) => ({ cutOff: { maxTokens }, text: '{"findings":[{"post":1,"quote":"ha' });

const words = (seed: number) => Array.from({ length: 14 }, (_, i) => createHash('sha256').update(`${seed}.${i}`).digest('hex').slice(0, 6)).join(' ');
const posts = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ text: `Statement: ${words(from + i)}${'.'.repeat(i % 3)}`, views: 1000 }));
const world: World = {
  channels: { alpha: channel('1', 'alpha', 'Alpha'), beta: channel('2', 'beta', 'Beta') },
  similar: { alpha: ['beta'], beta: [] },
  posts: { alpha: posts(0, 14), beta: posts(100, 13) },
};

beforeAll(async () => {
  ({ db, llm, startRun } = await loadPipeline());
  const { registerRuns } = await import('../../src/server/api/runs.js');
  const { registerQuestions } = await import('../../src/server/questions/routes.js');
  const { registerMissingParts } = await import('../../src/server/questions/missingRoutes.js');
  const { registerDeletion } = await import('../../src/server/api/deletion.js');
  app = appOf(registerRuns, registerQuestions(noCheck), registerMissingParts, registerDeletion);
  (await import('../../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  setWorld(world);
  const fallback = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    models.push(opts.model);
    // A model of the subscription answers as the one of OpenRouter in its place.
    const as = opts.model.startsWith('claude-subscription/') ? (opts.model.includes('haiku') ? 'test/reader' : 'test/reconciler') : opts.model;
    if (as !== 'test/reader' && as !== 'test/reconciler') return fallback(opts);
    const req = bodyOf(opts.user);
    if (as === 'test/reader') readerCalls.push(req);
    else reconcilerCalls.push(req);
    const given = (await (as === 'test/reader' ? reader(req, opts.maxTokens!) : staged(req, reconciler))) as { cutOff?: unknown; text?: string };
    if (typeof given === 'object' && given.cutOff) return { model: opts.model, usage, text: given.text!, cutOff: given.cutOff as { maxTokens: number } };
    if (as === 'test/reader' && typeof given !== 'string') read.push(...req.posts.map((p: Asked) => p.text));
    return { model: opts.model, usage, text: typeof given === 'string' ? given : JSON.stringify(given) };
  });
});

beforeEach(() => {
  reader = goodReader;
  reconciler = goodReconciler;
  readerCalls = [];
  reconcilerCalls = [];
  read = [];
});

const call = async <T>(method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T };
};

let selectionId = '';
beforeAll(async () => {
  const project = db.createProject({
    name: 'Harbour',
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'harbour life', coverage: ['walls'], sections: ['What happened'], sourceNote: '', filterRules: [] },
    seeds: [world.channels.alpha!].map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings: { depth: 2, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
  });
  reader = goodReader;
  reconciler = goodReconciler;
  selectionId = (await waitForRun(db, (await startRun(project.id)).runId)).selectionId!;
});

const start = async () => {
  const res = await call<{ runId: string; analysisId: string }>('POST', `/api/selections/${selectionId}/analyses`, { question: 'Who speaks about the wall?' });
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return res.body;
};
const ask = async () => {
  const started = await start();
  return { ...started, run: await waitForRun(db, started.runId) };
};
const complete = (analysisId: string) => call<{ runId: string; error?: string }>('POST', `/api/analyses/${analysisId}/missing-parts`);
const completed = async (analysisId: string) => {
  const res = await complete(analysisId);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return waitForRun(db, res.body.runId);
};
const analysisOf = async (id: string) => (await call<{ analysis: AnalysisView }>('GET', `/api/analyses/${id}`)).body.analysis;
const findingsOf = async (id: string) => (await call<{ findings: FindingView[] }>('GET', `/api/analyses/${id}/findings`)).body.findings;
/** What a table says, without the row ids. */
const table = async (id: string) =>
  (await findingsOf(id)).map(({ number, part, postId, quote, translation, verified, values }) => ({ number, part, postId, quote, translation, verified, values }));
const survivors = () => db.listPosts(selectionId, { stage: 'jev' }).map((p) => p.text);

/** Each round fails in its own way, by a number made from the seed, the round and the first post asked about. */
const FAILURES = ['broken', 'cut', 'time', 'refused', 'server', 'key', 'cancel', 'stop'] as const;
const pick = (...of: (string | number)[]) => parseInt(createHash('sha256').update(of.join('|')).digest('hex').slice(0, 8), 16);
/** Beside its good findings, one for some posts that names a post nobody gave the reader. */
const reachingReader = (req: Asked) => {
  const { findings } = goodReader(req);
  const reaching = req.posts.filter((p: Asked) => p.text.length % 4 === 0);
  return { findings: [...findings, ...reaching.map((p: Asked) => ({ post: 900, quote: wholeWords(p.text, 0, 25), translation: 'tr', values: {} }))] };
};

const isBeta = (req: Asked) => req.posts[0].channel === 'Beta';
const failBeta = (req: Asked) => (isBeta(req) ? 'broken' : goodReader(req));

/** The table of an analysis in which nothing failed. */
async function untroubled() {
  const { analysisId, run } = await ask();
  expect(run.status, run.error ?? '').toBe('done');
  return table(analysisId);
}

/** That every post was answered for once. */
const eachPostOnce = () => expect([...read].sort()).toEqual([...survivors()].sort());

describe('reading the missing parts', () => {
  it('asks only for them, ends with the table of an analysis in which nothing failed, and writes the answer once', async () => {
    const whole = await untroubled();
    reader = failBeta;
    read = [];
    const { analysisId } = await ask();
    const before = await analysisOf(analysisId);
    expect(before.status).toBe('incomplete');
    const failed = before.parts.filter((p) => p.state !== 'read');
    expect(failed.length).toBeGreaterThan(1);
    expect((await table(analysisId)).length).toBeLessThan(whole.length);

    reader = goodReader;
    readerCalls = [];
    reconcilerCalls = [];
    const run = await completed(analysisId);
    expect(run.status, run.error ?? '').toBe('done');
    expect(run).toMatchObject({ kind: 'question', analysisId });
    expect(readerCalls).toHaveLength(failed.length);
    expect(readerCalls.every(isBeta)).toBe(true);
    eachPostOnce();
    expect(await table(analysisId)).toEqual(whole);
    expect(writes(reconcilerCalls)).toHaveLength(1);
    const after = await analysisOf(analysisId);
    expect(after).toMatchObject({ status: 'finished', postsRead: after.posts, runId: run.id });
    expect(after.answer!.sections[0]!.statements[0]!.findings).toEqual(whole.map((f) => f.number));
    // All jobs' cost is the analysis'.
    expect(after.costUsd).toBeGreaterThan(before.costUsd);
  });

  it.each([
    ['OpenRouter', false, ['test/reader', 'test/reconciler']],
    ['the Claude subscription', true, ['claude-subscription/claude-haiku-5-5', 'claude-subscription/claude-sonnet-5-5']],
  ] as const)('asks the models the analysis began with on %s, however the switch stands now', async (_name, onClaude, began) => {
    const { switchChatModels } = await import('../../src/server/appSettings.js');
    // The start looks whether Claude Code can be asked.
    const claude = claudeStandIn();
    claude.play({});
    switchChatModels(onClaude);
    reader = failBeta;
    const { analysisId } = await ask();
    switchChatModels(!onClaude);
    reader = goodReader;
    models = [];
    const run = await completed(analysisId);
    claude.remove();
    switchChatModels(false);
    expect(run.status, run.error ?? '').toBe('done');
    expect([...new Set(models)]).toEqual(began);
  });

  it('of the subscription is not started while nobody is logged in there, whatever the switch says', async () => {
    const { switchChatModels } = await import('../../src/server/appSettings.js');
    const claude = claudeStandIn();
    claude.play({ auth: 'logged out' });
    switchChatModels(true);
    reader = failBeta;
    const { analysisId } = await ask();
    switchChatModels(false);
    models = [];
    const res = await complete(analysisId);
    claude.remove();
    expect(res.status).toBe(400);
    expect(res.body.error).toContain(CLAUDE_PROBLEMS['not-logged-in']);
    expect(models).toEqual([]);
  });

  it('is refused for a finished analysis, which stays as it is', async () => {
    const { analysisId } = await ask();
    const before = await analysisOf(analysisId);
    readerCalls = [];
    const res = await complete(analysisId);
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('finished');
    expect(readerCalls).toEqual([]);
    expect(await analysisOf(analysisId)).toEqual(before);
    expect((await complete('ana_missing')).status).toBe(404);
  });

  it('keeps the answer and asks no reconciler when nothing new could be read', async () => {
    reader = failBeta;
    const { analysisId } = await ask();
    const before = await analysisOf(analysisId);
    expect(before.answer).not.toBeNull();
    reconcilerCalls = [];
    const run = await completed(analysisId);
    expect(run.status).toBe('failed');
    expect(reconcilerCalls).toEqual([]);
    const after = await analysisOf(analysisId);
    expect(after.answer).toEqual(before.answer);
    expect(after.status).toBe('incomplete');
  });

  it('writes the answer from what is there when parts are still missing, and keeps exclusions with their finding', async () => {
    const firstOfAlpha = (req: Asked) => req.posts.some((p: Asked) => p.text === world.posts.alpha![0]!.text);
    reader = (req) => (isBeta(req) || firstOfAlpha(req) ? 'broken' : goodReader(req));
    const { analysisId } = await ask();
    const first = (await findingsOf(analysisId))[0]!;
    db.getDb().prepare('UPDATE findings SET excluded = 1 WHERE id = ?').run(first.id);
    reconcilerCalls = [];
    reader = (req) => (isBeta(req) ? goodReader(req) : 'broken');
    const run = await completed(analysisId);
    expect(run.status, run.error ?? '').toBe('done');
    const analysis = await analysisOf(analysisId);
    expect(analysis.status).toBe('incomplete');
    expect(analysis.answer).not.toBeNull();
    expect(writes(reconcilerCalls)).toHaveLength(1);
    const kept = (await findingsOf(analysisId)).filter((f) => f.excluded);
    expect(kept.map((f) => f.quote)).toEqual([first.quote]);
  });

  it('starts once when asked twice at once, and its selection isn’t deleted meanwhile', async () => {
    reader = failBeta;
    const { analysisId } = await ask();
    let release = () => {};
    const held = new Promise<void>((go) => (release = go));
    reader = async (req) => {
      await held;
      return goodReader(req);
    };
    const [one, two] = await Promise.all([complete(analysisId), complete(analysisId)]);
    expect([one.status, two.status].sort()).toEqual([202, 409]);
    expect((await analysisOf(analysisId)).status).toBe('running');
    expect((await call<object>('POST', `/api/analyses/${analysisId}/answer`, {})).status).toBe(409);
    const deletion = (await call<{ token: string }>('GET', `/api/selections/${selectionId}/deletion`)).body;
    expect((await call('DELETE', `/api/selections/${selectionId}`, { token: deletion.token })).status).toBe(409);
    release();
    expect((await waitForRun(db, (one.status === 202 ? one : two).body.runId)).status).toBe('done');
  });

  it('can be cancelled and started again without reading a post or storing a finding twice', async () => {
    const whole = await untroubled();
    reader = () => 'broken';
    read = [];
    const { analysisId } = await ask();
    let runId = '';
    reader = async (req) => {
      await call('POST', `/api/runs/${runId}/cancel`);
      return goodReader(req);
    };
    reconcilerCalls = [];
    const res = await complete(analysisId);
    runId = res.body.runId;
    expect((await waitForRun(db, runId)).status).toBe('cancelled');
    expect(reconcilerCalls).toEqual([]);
    const half = await analysisOf(analysisId);
    expect(half.postsRead).toBeGreaterThan(0);
    expect(half.postsRead).toBeLessThan(half.posts);
    expect(half.answer).toBeNull();

    reader = goodReader;
    expect((await completed(analysisId)).status).toBe('done');
    eachPostOnce();
    expect(await table(analysisId)).toEqual(whole);
    expect((await analysisOf(analysisId)).status).toBe('finished');
  });

  it('works after the server stopped during the reading', async () => {
    const whole = await untroubled();
    read = [];
    let stuck = 0;
    reader = (req) => (stuck++ < 2 ? goodReader(req) : new Promise(() => {}));
    const { runId, analysisId } = await start();
    await vi.waitFor(async () => expect((await analysisOf(analysisId)).postsRead).toBeGreaterThan(0));
    const { failInterruptedRuns } = await import('../../src/server/atStart.js');
    failInterruptedRuns(); // what the next start does
    expect(db.getRun(runId)!.status).toBe('failed');
    reader = goodReader;
    expect((await completed(analysisId)).status).toBe('done');
    eachPostOnce();
    expect(await table(analysisId)).toEqual(whole);
  });

  it('stops at a refused key, keeps what it read, and leaves the rest for another time', async () => {
    reader = () => 'broken';
    const { analysisId } = await ask();
    let n = 0;
    reader = (req) => {
      if (n++ < 2) return goodReader(req);
      throw Object.assign(new Error('OpenRouter refused the key.'), { status: 401 });
    };
    reconcilerCalls = [];
    expect((await completed(analysisId)).status).toBe('failed');
    expect(reconcilerCalls).toEqual([]);
    const half = await analysisOf(analysisId);
    expect(half.postsRead).toBeGreaterThan(0);
    reader = goodReader;
    expect((await completed(analysisId)).status).toBe('done');
    eachPostOnce();
  });

  it('halves a part whose answer didn’t fit within the run, until it fits, and reads no post twice', async () => {
    const whole = await untroubled();
    // Beta's answers fit only for one post, so a part of more is halved until it is alone.
    reader = (req, maxTokens) => (isBeta(req) && req.posts.length > 1 ? cutOff(maxTokens) : goodReader(req));
    read = [];
    readerCalls = [];
    const { analysisId } = await ask();
    const analysis = await analysisOf(analysisId);
    expect(analysis.status).toBe('finished');
    expect(analysis.parts.every((p) => p.state === 'read' && p.error === null)).toBe(true);
    eachPostOnce();
    expect(await table(analysisId)).toEqual(whole);

    const { rebuildRequests } = await import('../../src/server/questions/rebuild.js');
    const rebuilt = rebuildRequests(analysisId).flatMap((r) => (JSON.parse(r.user).posts as Asked[]).map((p) => p.text));
    expect([...rebuilt].sort()).toEqual([...survivors()].sort());
  });

  it('stores the findings that name no post given in one order, whichever half is read first', async () => {
    reader = reachingReader;
    const whole = await untroubled();
    reader = (req, maxTokens) => (isBeta(req) ? cutOff(maxTokens) : reachingReader(req));
    const { analysisId } = await ask();
    // The first half is slower than the second.
    let asked = 0;
    reader = async (req) => {
      if (asked++ % 2 === 0) await new Promise((go) => setTimeout(go, 30));
      return reachingReader(req);
    };
    expect((await completed(analysisId)).status).toBe('done');
    expect((await table(analysisId)).filter((f) => f.postId === null).length).toBeGreaterThan(1);
    expect(await table(analysisId)).toEqual(whole);
  });

  it('says of each half why it wasn’t read', async () => {
    reader = (req, maxTokens) => (isBeta(req) ? cutOff(maxTokens) : goodReader(req));
    const { analysisId, run } = await ask();
    // A part of which both halves fail is one failed part.
    expect(run.stats.reading!.partsFailed).toBe((await analysisOf(analysisId)).parts.filter((p) => p.state === 'failed').length);
    const cut = (await analysisOf(analysisId)).parts.find((p) => p.state === 'failed')!;
    expect(cut.unread!.length).toBeGreaterThan(2);
    // Each part has a limit of its own, but the page says the reason once.
    expect(new Set((await analysisOf(analysisId)).parts.filter((p) => p.halves || p.single).map((p) => p.error)).size).toBe(1);
    const config = (await import('../../src/server/config.js')).getConfig();
    config.llm.maxConcurrency = 1;
    let first: string | undefined;
    reader = (req, maxTokens) => {
      first ??= req.posts[0].text;
      return req.posts[0].text === first ? cutOff(maxTokens) : 'broken';
    };
    await completed(analysisId);
    config.llm.maxConcurrency = 2;
    const part = (await analysisOf(analysisId)).parts.find((p) => p.number === cut.number)!;
    const why = (error: string | null) => (error?.includes('too long') ? 'long' : error?.includes('couldn’t be read') ? 'unreadable' : error);
    expect(new Set(part.unread!.map((u) => why(u.error)))).toEqual(new Set(['long', 'unreadable']));
    expect(part.unread!.reduce((n, u) => n + u.posts, 0)).toBe(part.posts);
  });

  it('says that one post alone didn’t fit, and asks for it no more often than any part', async () => {
    const long = world.posts.beta![0]!.text;
    const only = (req: Asked) => req.posts.some((p: Asked) => p.text === long);
    reader = (req, maxTokens) => (only(req) ? cutOff(maxTokens) : goodReader(req));
    const { analysisId } = await ask();
    for (let press = 0; press < 8 && !(await analysisOf(analysisId)).parts.some((p) => p.single); press++) await completed(analysisId);
    const analysis = await analysisOf(analysisId);
    expect(analysis.posts - analysis.postsRead).toBe(1);
    expect(analysis.parts.find((p) => p.state !== 'read')).toMatchObject({ single: true });
    readerCalls = [];
    reconcilerCalls = [];
    expect((await completed(analysisId)).status).toBe('failed');
    expect(readerCalls).toHaveLength(2);
    expect(reconcilerCalls).toEqual([]);
  });

  it('isn’t started while the answer is being written', async () => {
    reader = failBeta;
    reconciler = () => 'broken';
    const { analysisId } = await ask();
    let release = () => {};
    const held = new Promise<void>((go) => (release = go));
    reconciler = async (req) => {
      await held;
      return goodReconciler(req);
    };
    const writing = await call<{ runId: string }>('POST', `/api/analyses/${analysisId}/answer`, {});
    expect(writing.status).toBe(202);
    expect((await complete(analysisId)).status).toBe(409);
    release();
    expect((await waitForRun(db, writing.body.runId)).status).toBe('done');
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])('ends as if nothing had failed, whatever fails in however many rounds (%i)', async (seed) => {
    const config = (await import('../../src/server/config.js')).getConfig();
    const { failInterruptedRuns } = await import('../../src/server/atStart.js');
    reader = reachingReader;
    const whole = await untroubled();
    read = [];

    const jobs: { runId: string }[] = [];
    let analysisId = '';
    let paid = 0;
    const ROUNDS = 5;
    for (let round = 0; round < 12; round++) {
      let hangs = false;
      let writingOnly = false;
      let runId = '';
      reconcilerCalls = [];
      const readBefore = read.length;
      reconciler = (req) => {
        paid++;
        return goodReconciler(req);
      };
      reader = async (req, maxTokens) => {
        const n = pick(seed, round, req.posts[0].text);
        const kind = round < ROUNDS && n % 10 < 6 ? FAILURES[(n >> 4) % FAILURES.length] : 'none';
        if (hangs || kind === 'stop') {
          hangs = true;
          return new Promise(() => {});
        }
        if (kind === 'time') throw new llm.LlmError('No answer in time', undefined, undefined, 'timed_out');
        if (kind === 'refused') throw new llm.LlmError('Refused', 404);
        if (kind === 'server') throw new llm.LlmError('A problem', 502);
        if (kind === 'key') throw new llm.LlmError('Refused the key', 401);
        if (kind === 'cancel') await call('POST', `/api/runs/${runId}/cancel`);
        paid++;
        if (kind === 'broken') return 'broken';
        return kind === 'cut' ? cutOff(maxTokens) : reachingReader(req);
      };
      // One at a time when the server stops: then nothing else is on its way that could still end.
      config.llm.maxConcurrency = round < ROUNDS ? 1 : 2;
      if (round === 0) ({ runId, analysisId } = await start());
      else {
        writingOnly = false;
        const again = await complete(analysisId);
        // A job that was cancelled while it read the last halves leaves nothing but the answer to write.
        writingOnly = again.status !== 202;
        runId = again.status === 202 ? again.body.runId : (await call<{ runId: string }>('POST', `/api/analyses/${analysisId}/answer`, {})).body.runId;
      }
      jobs.push({ runId });
      await vi.waitFor(() => {
        if (hangs) failInterruptedRuns(); // what the next start does
        expect(db.getRun(runId)!.status).not.toBe('running');
      });

      const run = db.getRun(runId)!;
      const analysis = await analysisOf(analysisId);
      const now = await table(analysisId);
      expect(analysis.postsRead).toBe(read.length);
      expect(new Set(read).size).toBe(read.length);
      expect(now.map((f) => f.number)).toEqual(now.map((_, i) => i + 1));
      // An answer that stands names the findings of the table as it is.
      if (analysis.answer) expect(analysis.answer.sections[0]!.statements[0]!.findings).toEqual(now.filter((f) => f.verified).map((f) => f.number));
      expect(writes(reconcilerCalls)).toHaveLength(run.status === 'done' ? 1 : 0);
      if (run.status === 'done' && !writingOnly) expect(read.length).toBeGreaterThan(readBefore);
      expect(analysis.costUsd).toBeCloseTo(paid * usage.costUsd, 6);
      expect(analysis.costUsd).toBeCloseTo(jobs.reduce((n, j) => n + db.getRun(j.runId)!.stats.cost.totalUsd, 0), 6);
      if (analysis.status === 'finished') break;
    }
    config.llm.maxConcurrency = 2;
    const analysis = await analysisOf(analysisId);
    expect(analysis.status).toBe('finished');
    expect(analysis.parts.every((p) => p.state === 'read' && p.error === null)).toBe(true);
    eachPostOnce();
    expect(await table(analysisId)).toEqual(whole);
  });

  it.each([404, 400])('says when the reader model is gone or refuses, status %i', async (status) => {
    reader = () => {
      throw Object.assign(new Error(`OpenRouter refused, status ${status}`), { status });
    };
    const { analysisId } = await ask();
    expect(await analysisOf(analysisId)).toMatchObject({ readerRefused: true });
    reader = goodReader;
    expect((await completed(analysisId)).status).toBe('done');
    expect((await analysisOf(analysisId)).readerRefused).toBe(false);
  });

  it('asks nothing when the posts no longer split into the stored parts', async () => {
    reader = failBeta;
    const { analysisId } = await ask();
    db.getDb().prepare('UPDATE analysis_parts SET posts = posts + 1 WHERE analysis_id = ? AND number = 1').run(analysisId);
    readerCalls = [];
    const res = await complete(analysisId);
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('Ask the question again');
    expect(readerCalls).toEqual([]);
  });

  it('asks nothing without a key, and says why', async () => {
    reader = failBeta;
    const { analysisId } = await ask();
    const { setSecret } = await import('../../src/server/secrets.js');
    readerCalls = [];
    setSecret('llm.apiKey', null);
    try {
      const res = await complete(analysisId);
      expect(res.status).toBe(400);
      expect(res.body.error).toContain('No OpenRouter key');
      expect(readerCalls).toEqual([]);
    } finally {
      setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
    }
  });

  it('starts nothing where every post was read and only the answer is missing', async () => {
    reconciler = () => 'broken';
    const { analysisId } = await ask();
    const res = await complete(analysisId);
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('Every post was read');
  });

  it('halves a stored cut part of two posts instead of asking it whole again', async () => {
    const { getConfig } = await import('../../src/server/config.js');
    const { partChars } = getConfig().analysis;
    // Two posts to a part.
    getConfig().analysis.partChars = 450;
    try {
      reader = failBeta;
      const { analysisId } = await ask();
      const failed = (await analysisOf(analysisId)).parts.filter((p) => p.state !== 'read');
      expect(Math.max(...failed.map((p) => p.posts))).toBe(2);
      await storedBefore130(analysisId);
      reader = goodReader;
      readerCalls = [];
      expect((await completed(analysisId)).status).toBe('done');
      expect(Math.max(...readerCalls.map((c) => c.posts.length))).toBe(1);
    } finally {
      getConfig().analysis.partChars = partChars;
    }
  });

  it('expects on the Claude subscription the tokens that the dollars count on OpenRouter', async () => {
    const { switchChatModels } = await import('../../src/server/appSettings.js');
    // A dollar a million tokens, both ways, so that a price is a count of tokens.
    const list = vi.spyOn(llm, 'listModels').mockResolvedValue({ chat: ['test/reader', 'test/reconciler'].map((id) => ({ id, name: id, promptPrice: 1, completionPrice: 1 })), decisions: [] } as never);
    const priced = async (onClaude: boolean) => {
      switchChatModels(onClaude);
      reader = failBeta;
      const { analysisId } = await ask();
      const res = await call<CostRange>('GET', `/api/analyses/${analysisId}/missing-parts`);
      switchChatModels(false);
      return res.body;
    };
    const open = await priced(false);
    const claude = await priced(true);
    list.mockRestore();
    expect(open.tokens).toBeUndefined();
    expect(claude.costUsd).toBe(0);
    // Claude Code's own 600 tokens a request: the 3 that read the missing parts, and those that group, check and write.
    expect(claude.tokens).toBe(Math.round(open.costUsd! * 1e6) + 600 * 6);
  });

  it('says what reading them costs at most, or that it isn’t known', async () => {
    reader = failBeta;
    const { analysisId } = await ask();
    const list = vi.spyOn(llm, 'listModels').mockResolvedValue({ chat: [{ id: 'test/reader', name: 'r', promptPrice: 1, completionPrice: 2 }, { id: 'test/reconciler', name: 'w', promptPrice: 3, completionPrice: 9 }], decisions: [] } as never);
    const res = await call<{ costUsd: number | null }>('GET', `/api/analyses/${analysisId}/missing-parts`);
    expect(res.status).toBe(200);
    expect(res.body.costUsd).toBeGreaterThan(0);
    list.mockRejectedValue(new Error('no list'));
    expect((await call<{ costUsd: number | null }>('GET', `/api/analyses/${analysisId}/missing-parts`)).body.costUsd).toBeNull();
  });

  /**
   * An analysis as it was stored before #130: a cut part is one piece over all its posts, and the
   * reconciler's effort and wording are those of then. The part size asked for since is another one.
   */
  async function storedBefore130(analysisId: string) {
    const d = db.getDb();
    d.prepare(
      "UPDATE analyses SET snapshot = json_set(snapshot, '$.reconciler.reasoningEffort.recorded', 'medium', '$.reconciler.wording.recorded', 1) WHERE id = ?",
    ).run(analysisId);
    d.prepare(
      "UPDATE analysis_parts SET pieces = json_array(json_object('from', 0, 'to', posts, 'state', 'cut', 'error', 'too long')) WHERE analysis_id = ? AND state != 'read'",
    ).run(analysisId);
  }
  const asked = () => vi.mocked(llm.chat).mock.calls.map(([o]) => ({ model: o.model, room: o.maxTokens, effort: o.reasoningEffort, req: bodyOf(o.user) }));

  it('reads a part stored before #130 within its stored bounds, with all the room, halved when cut off', async () => {
    reader = failBeta;
    const { analysisId } = await ask();
    const failed = (await analysisOf(analysisId)).parts.filter((p) => p.state !== 'read');
    await storedBefore130(analysisId);
    const { getConfig } = await import('../../src/server/config.js');
    const was = getConfig().analysis.partChars;
    getConfig().analysis.partChars = 100;
    try {
      // Whatever holds more than one post doesn't fit.
      reader = (req, maxTokens) => (req.posts.length > 1 ? cutOff(maxTokens) : goodReader(req));
      read = [];
      vi.mocked(llm.chat).mockClear();
      const run = await completed(analysisId);
      expect(run.status, run.error ?? '').toBe('done');

      const readers = asked().filter((c) => c.model === 'test/reader');
      expect(new Set(readers.map((c) => c.room))).toEqual(new Set([16_000]));
      // The first requests are halves of the stored parts, not the whole stored part again.
      const largest = Math.max(...failed.map((p) => p.posts));
      expect(Math.max(...readers.map((c) => c.req.posts.length))).toBe(Math.ceil(largest / 2));
      // Each missing post is read once, and no post of a part that was read before.
      expect(read).toHaveLength(failed.reduce((n, p) => n + p.posts, 0));
      expect(new Set(read).size).toBe(read.length);
      expect(await analysisOf(analysisId)).toMatchObject({ status: 'finished' });
      // A stored analysis keeps the reconciler's effort it was made with.
      expect(asked().filter((c) => c.model === 'test/reconciler').map((c) => c.effort)).toEqual(['medium', 'medium']);
    } finally {
      getConfig().analysis.partChars = was;
    }
  });

  it('writes the missing answer of an analysis stored before #130 with the settings of now', async () => {
    reader = failBeta;
    reconciler = () => 'broken';
    const { analysisId } = await ask();
    expect((await analysisOf(analysisId)).answer).toBeNull();
    await storedBefore130(analysisId);
    reconciler = goodReconciler;
    vi.mocked(llm.chat).mockClear();
    const res = await call<{ runId: string }>('POST', `/api/analyses/${analysisId}/answer`);
    expect(res.status).toBe(202);
    expect((await waitForRun(db, res.body.runId)).status).toBe('done');
    expect(asked().map((c) => [c.model, c.effort])).toEqual([
      ['test/reconciler', 'low'],
      ['test/reconciler', 'low'],
    ]);
  });
});
