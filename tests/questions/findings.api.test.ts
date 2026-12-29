import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from '../fixtures/bubble.js';
import { numbersSent, staged, writes } from '../fixtures/staged.js';
import { NO_FILTER, facetsOf, filterFindings } from '../../src/shared/findingFilter.js';
import type { AnalysisView, FindingView } from '../../src/shared/questions.js';
import { wholeWords } from '../helpers/wholeWords.js';
import { appOf } from '../helpers/appOf.js';

/**
 * Working with the findings (#108), through the HTTP API with a fake model gateway: excluding by
 * hand, writing the answer again, opening a finding's post, and deleting an analysis.
 */

fs.writeFileSync(
  process.env.CONFIG_PATH!,
  patchedConfig([
    ["readerModel: ''", 'readerModel: test/reader'],
    ["reconcilerModel: ''", 'reconcilerModel: test/reconciler'],
    ['partChars: 12000', 'partChars: 900'],
  ]),
);

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let app: FastifyInstance;

const usage = { inputTokens: 1000, outputTokens: 300, costUsd: 0.001 };
type Asked = Record<string, any>;
const bodyOf = (user: string): Asked => JSON.parse(user.split('\n\nYour previous answer was rejected')[0]!);

let reader: (req: Asked) => unknown;
let reconciler: (req: Asked) => unknown;
let readerCalls: Asked[] = [];
let reconcilerCalls: Asked[] = [];

const goodReader = (req: Asked) => ({
  findings: req.posts.map((p: Asked) => ({ post: p.post, quote: wholeWords(p.text, 0, 20), translation: `tr ${p.post}`, values: { Side: 'for', Who: 'council' } })),
});
const goodReconciler = (req: Asked) => ({
  sections: [{ title: 'Positions', statements: [{ text: 'They are for it.', findings: req.findings.map((f: Asked) => f.finding) }] }],
  groups: [],
  names: [],
});

const words = (seed: number) => Array.from({ length: 14 }, (_, i) => createHash('sha256').update(`${seed}.${i}`).digest('hex').slice(0, 6)).join(' ');
const posts = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ text: `Statement: ${words(from + i)}`, views: 1000 }));
const world: World = {
  channels: { alpha: channel('1', 'alpha', 'Alpha'), beta: channel('2', 'beta', 'Beta') },
  similar: { alpha: ['beta'], beta: [] },
  posts: { alpha: posts(0, 14), beta: posts(100, 9) },
};

beforeAll(async () => {
  ({ db, llm, startRun } = await loadPipeline());
  const { registerRuns } = await import('../../src/server/api/runs.js');
  const { registerQuestions } = await import('../../src/server/questions/routes.js');
  const { registerFindings } = await import('../../src/server/questions/findingRoutes.js');
  const { registerMissingParts } = await import('../../src/server/questions/missingRoutes.js');
  const { registerPrompts } = await import('../../src/server/api/prompts.js');
  const { registerTrials } = await import('../../src/server/questions/trialRoutes.js');
  const { registerDeletion } = await import('../../src/server/api/deletion.js');
  const { checkForRun } = await import('../../src/server/scopeCheck/attach.js');
  app = appOf(registerRuns, registerQuestions(checkForRun), registerFindings, registerMissingParts, registerPrompts, registerTrials, registerDeletion);
  (await import('../../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  setWorld(world);
  const fallback = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    const answer = opts.model === 'test/reader' ? reader : opts.model === 'test/reconciler' ? (req: Asked) => staged(req, reconciler) : null;
    if (!answer) return fallback(opts);
    const req = bodyOf(opts.user);
    (answer === reader ? readerCalls : reconcilerCalls).push(req);
    const given = await answer(req);
    return { model: opts.model, usage, text: typeof given === 'string' ? given : JSON.stringify(given) };
  });
});

beforeEach(() => {
  reader = goodReader;
  reconciler = goodReconciler;
  readerCalls = [];
  reconcilerCalls = [];
});

const call = async <T>(method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T };
};

let count = 0;
let selectionId = '';
let projectId = '';
beforeAll(async () => {
  const project = db.createProject({
    name: `Harbour ${++count}`,
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'harbour life', coverage: ['walls'], sections: ['What happened'], sourceNote: '', filterRules: [] },
    seeds: [world.channels.alpha!].map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings: { depth: 2, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
  });
  projectId = project.id;
});
beforeAll(async () => {
  const run = await waitForRun(db, (await startRun(projectId)).runId);
  selectionId = run.selectionId!;
});

const COLUMNS = [
  { name: 'Side', description: 'for or against', type: 'list', values: ['for', 'against'] },
  { name: 'Who', description: 'who says it', type: 'text' },
];

async function start(request: object = { question: 'Who is for the wall?', columns: COLUMNS }) {
  const res = await call<{ runId: string; analysisId: string; error?: string }>('POST', `/api/selections/${selectionId}/analyses`, request);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return res.body;
}
async function ask(request?: object) {
  const res = await start(request);
  return { ...res, run: await waitForRun(db, res.runId) };
}
const writeAnswer = (id: string) => call<{ runId: string; error?: string }>('POST', `/api/analyses/${id}/answer`);
const analysisOf = async (id: string) => (await call<{ analysis: AnalysisView }>('GET', `/api/analyses/${id}`)).body.analysis;
const findingsOf = async (id: string) => (await call<{ findings: FindingView[] }>('GET', `/api/analyses/${id}/findings`)).body.findings;

const exclude = (id: string, numbers: number[], reason?: string) =>
  call<{ changed: number[]; error?: string }>('POST', `/api/analyses/${id}/findings/exclude`, { numbers, ...(reason === undefined ? {} : { reason }) });
const include = (id: string, numbers: number[]) => call<{ changed: number[] }>('POST', `/api/analyses/${id}/findings/include`, { numbers });
const rewrite = (id: string) => call<{ runId: string; analysisId: string; error?: string }>('POST', `/api/analyses/${id}/rewrite`);
/** Every stored row of an analysis, to show that nothing of it changes. */
const rowsOf = (id: string) =>
  JSON.stringify([
    db.getDb().prepare('SELECT * FROM analyses WHERE id = ?').get(id),
    db.getDb().prepare('SELECT * FROM findings WHERE analysis_id = ? ORDER BY id').all(id),
    db.getDb().prepare('SELECT * FROM analysis_parts WHERE analysis_id = ? ORDER BY number').all(id),
  ]);

/** Every third finding is made up, so that it is unverified. */
const partlyMadeUp = (req: Asked) => ({
  findings: req.posts.map((p: Asked) => ({ post: p.post, quote: p.post % 3 === 0 ? 'never said by anyone' : wholeWords(p.text, 0, 20), translation: 't', values: { Side: 'for', Who: 'x' } })),
});

describe('excluding a finding by hand', () => {
  it('marks it with the reason, keeps its number, and can be taken back', async () => {
    const { analysisId } = await ask();
    const before = await findingsOf(analysisId);
    const answer = (await analysisOf(analysisId)).answer;
    const rows = rowsOf(analysisId);

    expect((await exclude(analysisId, [2], '  not about the wall  ')).body).toEqual({ changed: [2] });
    let findings = await findingsOf(analysisId);
    expect(findings.map((f) => f.number)).toEqual(before.map((f) => f.number));
    expect(findings[1]).toMatchObject({ number: 2, excluded: true, excludedReason: 'not about the wall', quote: before[1]!.quote });
    expect(await analysisOf(analysisId)).toMatchObject({ status: 'finished', excluded: 1, excludedSince: 1, answer });

    // Excluded already: the reason is replaced, and nothing counts as newly excluded.
    expect((await exclude(analysisId, [2, 3], 'wrong')).body).toEqual({ changed: [3] });
    expect((await include(analysisId, [2, 3, 4])).body).toEqual({ changed: [2, 3] });
    findings = await findingsOf(analysisId);
    expect(findings).toEqual(before);
    expect(await analysisOf(analysisId)).toMatchObject({ excluded: 0, excludedSince: 0, answer });
    expect(rowsOf(analysisId)).toBe(rows);
  });

  it('does many at once, and refuses numbers that aren’t a list and an analysis that isn’t there', async () => {
    const { analysisId } = await ask();
    const all = (await findingsOf(analysisId)).map((f) => f.number);
    expect((await exclude(analysisId, [...all, 9999])).body).toEqual({ changed: all });
    expect((await exclude(analysisId, 'all' as never)).status).toBe(400);
    expect((await exclude(analysisId, [1], 'x'.repeat(501))).status).toBe(400);
    expect((await exclude('ana_nothing', [1])).status).toBe(404);
  });

  it('refuses a number that is none, and takes a reason of the longest length, blanks around it not counted', async () => {
    const { analysisId } = await ask();
    for (const number of [0, -1, 1.5]) expect((await exclude(analysisId, [number])).status, String(number)).toBe(400);
    expect((await exclude(analysisId, [1], 'x'.repeat(500))).status).toBe(200);
    expect((await exclude(analysisId, [1], `  ${'y'.repeat(500)}  `)).status).toBe(200);
  });

  it('replaces a reason, takes it away with an empty one, and keeps it without one', async () => {
    const { analysisId } = await ask();
    const reason = async () => (await findingsOf(analysisId))[0]!.excludedReason;
    await exclude(analysisId, [1], 'first');
    await exclude(analysisId, [1], 'second');
    expect(await reason()).toBe('second');
    await exclude(analysisId, [1]);
    expect(await reason()).toBe('second');
    await exclude(analysisId, [1], ' ');
    expect(await reason()).toBeNull();
  });

  it('doesn’t count an unverified finding as one the answer rests on', async () => {
    reader = partlyMadeUp;
    const { analysisId } = await ask();
    const unverified = (await findingsOf(analysisId)).find((f) => !f.verified)!;
    await exclude(analysisId, [unverified.number]);
    expect(await analysisOf(analysisId)).toMatchObject({ excluded: 1, excludedSince: 0 });
  });

  it('waits for a running job: numbers move while posts are read, and the answer being written has its findings already', async () => {
    let free = () => {};
    reconciler = (req) => ('posts' in req ? new Promise((resolve) => (free = () => resolve(goodReconciler(req)))) : goodReconciler(req));
    const started = await start();
    await vi.waitFor(() => expect(writes(reconcilerCalls)).toHaveLength(1));
    expect((await exclude(started.analysisId, [1])).status).toBe(409);
    expect((await include(started.analysisId, [1])).status).toBe(409);
    free();
    await waitForRun(db, started.runId);
    expect((await exclude(started.analysisId, [1])).body).toEqual({ changed: [1] });
    expect(await analysisOf(started.analysisId)).toMatchObject({ excludedSince: 1 });
  });

  it('keeps a finding excluded before the answer out of the count since it was written', async () => {
    reconciler = () => 'broken';
    const { analysisId } = await ask();
    await exclude(analysisId, [1]);
    reconciler = goodReconciler;
    await waitForRun(db, (await writeAnswer(analysisId)).body.runId);
    expect(await analysisOf(analysisId)).toMatchObject({ excluded: 1, excludedSince: 0 });
  });
});

describe('taking a finding back after the answer was written', () => {
  it('counts the ones the answer was written without, and no other', async () => {
    const { analysisId } = await ask();
    await exclude(analysisId, [1]);
    // Excluded after the answer: it rests on it, so taking it back changes nothing about that.
    await include(analysisId, [1]);
    expect(await analysisOf(analysisId)).toMatchObject({ excludedSince: 0, takenBackSince: 0 });

    reconciler = () => 'broken';
    const late = await ask();
    await exclude(late.analysisId, [1]);
    reconciler = goodReconciler;
    await waitForRun(db, (await writeAnswer(late.analysisId)).body.runId);
    expect(await analysisOf(late.analysisId)).toMatchObject({ excludedSince: 0, takenBackSince: 0 });
    await include(late.analysisId, [1]);
    expect(await analysisOf(late.analysisId)).toMatchObject({ takenBackSince: 1 });
    await exclude(late.analysisId, [1]);
    expect(await analysisOf(late.analysisId)).toMatchObject({ takenBackSince: 0 });
  });
});

describe('writing the answer again', () => {
  it('asks the reconciler only, over the findings that aren’t excluded, and leaves the first analysis as it was', async () => {
    reader = partlyMadeUp;
    const { analysisId } = await ask();
    await exclude(analysisId, [1], 'a mistake');
    const first = await analysisOf(analysisId);
    const firstFindings = await findingsOf(analysisId);
    const rows = rowsOf(analysisId);
    readerCalls = [];
    reconcilerCalls = [];

    const again = await rewrite(analysisId);
    expect(again.status, JSON.stringify(again.body)).toBe(202);
    const run = await waitForRun(db, again.body.runId);
    expect(run.status, run.error ?? '').toBe('done');
    expect(run.kind).toBe('question');

    expect(readerCalls).toEqual([]);
    expect(writes(reconcilerCalls)).toHaveLength(1);
    const sent = numbersSent(writes(reconcilerCalls)[0]!);
    expect(sent).toEqual(firstFindings.filter((f) => f.verified && !f.excluded).map((f) => f.number));

    expect(rowsOf(analysisId)).toBe(rows);
    expect(await findingsOf(analysisId)).toEqual(firstFindings);
    expect(await analysisOf(analysisId)).toEqual(first);

    const next = await analysisOf(again.body.analysisId);
    expect(next).toMatchObject({
      status: 'finished',
      madeFrom: { id: analysisId, createdAt: first.createdAt, deleted: false },
      question: first.question,
      columns: first.columns,
      posts: first.posts,
      postsRead: first.postsRead,
      findings: first.findings,
      unverified: first.unverified,
      excluded: 1,
      excludedSince: 0,
      costUsd: 2 * usage.costUsd,
      reading: null,
    });
    expect(first.madeFrom).toBeNull();
    const nextFindings = await findingsOf(again.body.analysisId);
    expect(nextFindings.map(({ id: _id, ...f }) => f)).toEqual(firstFindings.map(({ id: _id, ...f }) => f));
    const list = await call<{ analyses: { id: string; madeFrom: unknown }[] }>('GET', `/api/selections/${selectionId}/analyses`);
    expect(list.body.analyses.find((a) => a.id === again.body.analysisId)!.madeFrom).toMatchObject({ id: analysisId });
  });

  it('never counts or sends a finding with the post’s words whose reader had written others (#127)', async () => {
    // One letter left out of the first post's quote: nearly what the post says, and not what it says.
    const said = (text: string) => wholeWords(text, 0, 20);
    reader = (req) => ({
      findings: req.posts.map((p: Asked) => ({
        post: p.post,
        quote: p.text === world.posts.alpha![0]!.text ? said(p.text).replace('Statement', 'Statment') : said(p.text),
        translation: 't',
        values: { Side: 'for', Who: 'council' },
      })),
    });
    const { analysisId } = await ask();
    const findings = await findingsOf(analysisId);
    const differing = findings.filter((f) => f.reason === 'wording_differs');
    expect(differing).toHaveLength(1);
    const [f] = differing;
    expect(f).toMatchObject({ verified: false, quote: said(world.posts.alpha![0]!.text) });
    expect(f!.readerQuote).toContain('Statment');

    const columns = (await analysisOf(analysisId)).columns;
    expect(await analysisOf(analysisId)).toMatchObject({ findings: findings.length, unverified: 1, corrected: 0 });
    expect(facetsOf(findings, NO_FILTER, columns).verified).toEqual({ yes: findings.length - 1, no: 1 });
    const numbers = (verified: boolean) => filterFindings(findings, { ...NO_FILTER, verified }, columns).map((x) => x.number);
    expect(numbers(false)).toEqual([f!.number]);
    expect(numbers(true)).not.toContain(f!.number);

    reconcilerCalls = [];
    const again = await rewrite(analysisId);
    await waitForRun(db, again.body.runId);
    expect(writes(reconcilerCalls).flatMap(numbersSent)).toEqual(numbers(true));
    expect(await analysisOf(again.body.analysisId)).toMatchObject({ unverified: 1, corrected: 0 });
    expect((await findingsOf(again.body.analysisId)).find((x) => x.number === f!.number)).toMatchObject({ verified: false, reason: 'wording_differs', readerQuote: f!.readerQuote });
  });

  it('keeps the prompt it was asked from and the one language of the whole analysis', async () => {
    const { prompts } = (await call<{ prompts: { id: string; values: { question: string; columns: object[] } }[] }>('GET', '/api/prompts')).body;
    const { id, values } = prompts.find((p) => p.id === 'positions')!;
    const { analysisId } = await ask({ question: values.question, columns: values.columns, language: 'auto', basedOn: { prompt: id } });
    const first = await analysisOf(analysisId);
    expect(first.prompt).toMatchObject({ id });
    expect(first.language).toContain('the language most of the posts are written in');
    const again = await rewrite(analysisId);
    await waitForRun(db, again.body.runId);
    const { prompt, language } = await analysisOf(again.body.analysisId);
    expect({ prompt, language }).toEqual({ prompt: first.prompt, language: first.language });
    expect([...new Set(reconcilerCalls.map((c) => c.answerLanguage))]).toEqual([first.language]);
  });

  it('says before the start what writing it again costs: the reconciler alone, at its price', async () => {
    const { analysisId } = await ask();
    const cost = () => call<{ costUsd: number | null }>('GET', `/api/analyses/${analysisId}/rewrite`);
    const list = (price: number | null) =>
      vi.spyOn(llm, 'listModels').mockResolvedValue({
        chat: price === null ? [] : [{ id: 'test/reconciler', name: 'r', contextLength: 100_000, promptPrice: price, completionPrice: price, description: '' }],
        decisions: [],
      });
    const spy = list(1);
    const one = (await cost()).body.costUsd!;
    expect(one).toBeGreaterThan(0);
    list(2);
    expect((await cost()).body.costUsd).toBeCloseTo(2 * one, 8);
    list(null);
    expect((await cost()).body.costUsd).toBeNull();
    await exclude(analysisId, (await findingsOf(analysisId)).map((f) => f.number));
    expect((await cost()).body.costUsd).toBe(0);
    spy.mockRestore();
    expect(writes(reconcilerCalls)).toHaveLength(1);
    expect((await call('GET', '/api/analyses/ana_nothing/rewrite')).status).toBe(404);
  });

  it('keeps the missing parts of an incomplete analysis missing, with why', async () => {
    reader = (req) => (req.posts[0].channel === 'Beta' ? 'broken' : goodReader(req));
    const { analysisId } = await ask();
    const first = await analysisOf(analysisId);
    const again = await rewrite(analysisId);
    await waitForRun(db, again.body.runId);
    const next = await analysisOf(again.body.analysisId);
    expect(next.status).toBe('incomplete');
    expect(next.parts).toEqual(first.parts);
    expect(next.postsRead).toBeLessThan(next.posts);
  });

  it('can have its missing parts read, which leaves the first analysis as it was', async () => {
    reader = (req) => (req.posts[0].channel === 'Beta' ? 'broken' : goodReader(req));
    const { analysisId } = await ask();
    const rows = rowsOf(analysisId);
    const again = await rewrite(analysisId);
    await waitForRun(db, again.body.runId);
    reader = goodReader;
    const read = await call<{ runId: string }>('POST', `/api/analyses/${again.body.analysisId}/missing-parts`);
    expect(read.status, JSON.stringify(read.body)).toBe(202);
    await waitForRun(db, read.body.runId);
    const next = await analysisOf(again.body.analysisId);
    expect(next).toMatchObject({ status: 'finished', postsRead: next.posts });
    expect(rowsOf(analysisId)).toBe(rows);
  });

  it('is refused without an answer, while a job runs, and for an analysis that isn’t there', async () => {
    reconciler = () => 'broken';
    const { analysisId } = await ask();
    expect((await rewrite(analysisId)).status).toBe(409);
    expect((await rewrite('ana_nothing')).status).toBe(404);
  });

  it('is refused while the missing parts of an answered analysis are read', async () => {
    reader = (req) => (req.posts[0].channel === 'Beta' ? 'broken' : goodReader(req));
    const { analysisId } = await ask();
    let free = () => {};
    const held = new Promise<void>((go) => (free = go));
    reader = async (req) => (await held, goodReader(req));
    const read = await call<{ runId: string }>('POST', `/api/analyses/${analysisId}/missing-parts`);
    expect(read.status, JSON.stringify(read.body)).toBe(202);
    const refused = await rewrite(analysisId);
    free();
    await waitForRun(db, read.body.runId);
    expect([refused.status, refused.body.error]).toEqual([409, 'This question is being worked on right now.']);
  });

  it('needs no key where no finding is left to write from, for a first answer and another', async () => {
    reconciler = () => 'broken';
    const { analysisId } = await ask();
    await exclude(analysisId, (await findingsOf(analysisId)).map((f) => f.number));
    const { setSecret } = await import('../../src/server/secrets.js');
    setSecret('llm.apiKey', null);
    try {
      const first = await writeAnswer(analysisId);
      expect(first.status, JSON.stringify(first.body)).toBe(202);
      await waitForRun(db, first.body.runId);
      const again = await rewrite(analysisId);
      expect(again.status, JSON.stringify(again.body)).toBe(202);
      await waitForRun(db, again.body.runId);
    } finally {
      setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
    }
  });

  it('says of the parts a cancelled question never reached that it was cancelled', async () => {
    const { getConfig } = await import('../../src/server/config.js');
    const { maxConcurrency } = getConfig().llm;
    getConfig().llm.maxConcurrency = 1;
    try {
      let runId = '';
      reader = async (req) => {
        await call('POST', `/api/runs/${runId}/cancel`);
        return goodReader(req);
      };
      const started = await start();
      runId = started.runId;
      expect((await waitForRun(db, runId)).status).toBe('cancelled');
      await waitForRun(db, (await writeAnswer(started.analysisId)).body.runId);
      const again = await rewrite(started.analysisId);
      await waitForRun(db, again.body.runId);
      const unread = (await analysisOf(again.body.analysisId)).parts.filter((p) => p.state !== 'read');
      expect(unread.length).toBeGreaterThan(0);
      expect(new Set(unread.map((p) => p.error))).toEqual(new Set(['The question was cancelled before their turn came.']));
    } finally {
      getConfig().llm.maxConcurrency = maxConcurrency;
    }
  });

  it('writes from nothing without asking a model when everything is excluded', async () => {
    const { analysisId } = await ask();
    await exclude(analysisId, (await findingsOf(analysisId)).map((f) => f.number));
    reconcilerCalls = [];
    const again = await rewrite(analysisId);
    await waitForRun(db, again.body.runId);
    expect(reconcilerCalls).toEqual([]);
    expect(await analysisOf(again.body.analysisId)).toMatchObject({ status: 'finished', answer: { model: null } });
  });
});

describe('opening a finding', () => {
  it('gives the whole stored post with the quote’s places, when it was captured, views and the link', async () => {
    const { analysisId } = await ask();
    const finding = (await findingsOf(analysisId))[0]!;
    const res = await call<{ post: Record<string, any> }>('GET', `/api/analyses/${analysisId}/findings/1/post`);
    expect(res.status).toBe(200);
    const post = res.body.post;
    expect(post).toMatchObject({ date: finding.date, url: finding.url, views: 1000 });
    expect(post.text.slice(finding.quoteStart!, finding.quoteEnd!)).toBe(finding.quote);
    expect(post.text.length).toBeGreaterThan(finding.quote.length);
    expect(Date.parse(post.capturedAt)).toBeGreaterThan(0);
    expect((await call('GET', `/api/analyses/${analysisId}/findings/9999/post`)).status).toBe(404);
  });

  it('says so where the reader named a post it wasn’t given', async () => {
    reader = () => ({ findings: [{ post: 99999, quote: 'x y z', translation: 't', values: {} }] });
    const { analysisId } = await ask();
    expect((await call('GET', `/api/analyses/${analysisId}/findings/1/post`)).status).toBe(404);
  });
});

describe('deleting an analysis', () => {
  const list = (id: string) => call<any>('GET', `/api/analyses/${id}/deletion`);
  const remove = (id: string, token: string) => call<any>('DELETE', `/api/analyses/${id}`, { token });

  it('names what goes, takes it, and leaves what was written from it usable', async () => {
    const { analysisId, runId } = await ask();
    const again = await rewrite(analysisId);
    await waitForRun(db, again.body.runId);
    // A trial of the question and a prompt saved from it are no part of it.
    const trial = await call<{ runId: string }>('POST', `/api/selections/${selectionId}/trials`, { question: 'Who is for the wall?', columns: COLUMNS, draw: 1 });
    await waitForRun(db, trial.body.runId);
    expect((await call('POST', '/api/prompts', { name: 'Walls', fromAnalysis: analysisId })).status).toBeLessThan(300);

    const d = db.getDb();
    const tables = (d.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((t) => t.name);
    const sizes = () => Object.fromEntries(tables.map((t) => [t, Number(d.prepare(`SELECT count(*) AS n FROM "${t}"`).get()!.n)]));
    const before = sizes();
    expect(before).toMatchObject({ trials: 1, prompts: 1 });
    const first = await analysisOf(analysisId);
    const { body, status } = await list(analysisId);
    expect(status).toBe(200);
    expect(body.inUse).toBeNull();
    expect(body.list).toMatchObject({ kind: 'analysis', id: analysisId, name: 'Who is for the wall?', analyses: [{ id: analysisId }], writtenFromIt: 1 });
    expect(body.list.runs.map((r: { id: string }) => r.id)).toEqual([runId]);

    expect((await remove(analysisId, 'old')).status).toBe(409);
    expect((await remove(analysisId, body.token)).status).toBe(200);
    expect((await call('GET', `/api/analyses/${analysisId}`)).status).toBe(404);
    expect((await list(analysisId)).status).toBe(404);
    expect(body.list.analyses[0].findings).toBe(first.findings);
    expect(sizes()).toEqual({
      ...before,
      analyses: before.analyses! - 1,
      analysis_parts: before.analysis_parts! - first.parts.length,
      findings: before.findings! - first.findings,
      // What the question kept of its scope check (#148).
      checks_of_runs: before.checks_of_runs! - 1,
    });
    expect((await call<{ run: { deleted: string[] } }>('GET', `/api/runs/${runId}`)).body.run.deleted).toEqual(['analysis']);

    const next = await analysisOf(again.body.analysisId);
    expect(next.madeFrom).toMatchObject({ id: analysisId, deleted: true });
    expect((await findingsOf(next.id)).length).toBeGreaterThan(0);
    expect((await rewrite(next.id)).status).toBe(202);
  });

  it('is refused while a job runs on it', async () => {
    const waiting: (() => void)[] = [];
    reader = (req) => new Promise((resolve) => waiting.push(() => resolve(goodReader(req))));
    const started = await start();
    await vi.waitFor(() => expect(readerCalls.length).toBeGreaterThan(0));
    const { body } = await list(started.analysisId);
    expect(body.inUse).toMatchObject({ runId: started.runId, kind: 'question' });
    expect((await remove(started.analysisId, body.token)).status).toBe(409);
    reader = goodReader;
    waiting.forEach((free) => free());
    await waitForRun(db, started.runId);
  });
});
