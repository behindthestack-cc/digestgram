import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline } from './fixtures/bubble.js';
import { fakeReader, READER, type FakeReader } from './helpers/fakeReader.js';
import { DEFAULT_LIMITS, type ScopeCheckView } from '../src/shared/scopeCheck.js';
import { appOf } from './helpers/appOf.js';

/** The replay of the measurement (#151) is the app's check: the same seed and answers give the same numbers. */
vi.setConfig({ testTimeout: 120_000 });
fs.writeFileSync(process.env.CONFIG_PATH!, patchedConfig([["readerModel: ''", 'readerModel: test/reader']]));

let db: Pipeline['db'];
let llm: Pipeline['llm'];
let startRun: Pipeline['startRun'];
let app: FastifyInstance;
let reader: FakeReader;
let replayModule: typeof import('../scripts/scopeMeasure/replay.js');
let scopeDb: typeof import('../src/server/db/scopeChecks.js');

const WORDS = 'harbour wall winter fisherman pier storm repair council boat tide ferry market bridge quay dredger lamp rope net crane'.split(' ');
const words = (n: number) => Array.from({ length: 25 }, (_, i) => WORDS[createHash('sha256').update(`${n}.${i}`).digest()[0]! % WORDS.length]).join(' ');
const hash = (n: number) => createHash('sha256').update(`p${n}`).digest()[1]! / 256;

/** Jev's answer and the second model's, from the marks of a post: spread over every band. */
const jevSays = (text: string): number => Number(/\[p=([\d.]+)\]/.exec(text)?.[1] ?? 0.02);
const readerSays = (text: string): boolean => text.includes('[match]');

function postsOfWorld(kept: number, dropped: number) {
  return Array.from({ length: kept + dropped }, (_, i) => {
    const inside = i < kept;
    const match = hash(i) < (inside ? 0.3 : 0.03);
    const p = match ? [0.9, 0.6, 0.25][i % 3]! : [0.02, 0.02, 0.1, 0.2, 0.4][i % 5]!;
    return { text: `${inside ? '' : '[rel=0.05] '}[p=${p}] ${match ? '[match] ' : ''}Statement ${i}: ${words(i)}.`, views: 1000 };
  });
}

const QUESTION = { question: 'Who speaks about the wall?', columns: [] as never[] };
const PRICES = { jev: { prompt: 0.02, completion: 0 }, chat: { prompt: 0.02, completion: 0.1 }, reader: { prompt: 0.02, completion: 0.1 } };

beforeAll(async () => {
  ({ db, llm, startRun } = await loadPipeline());
  const { registerScopeChecks } = await import('../src/server/scopeCheck/routes.js');
  app = appOf(registerScopeChecks);
  replayModule = await import('../scripts/scopeMeasure/replay.js');
  scopeDb = await import('../src/server/db/scopeChecks.js');
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  vi.spyOn(llm, 'listModels').mockResolvedValue({
    chat: ['test/reader', 'test/reconciler', READER].map((id) => ({ id, name: id, contextLength: 100_000, promptPrice: 0.02, completionPrice: 0.1, description: '' })),
    decisions: [{ id: 'typesafe/jev-1.14', name: 'jev', contextLength: 100_000, promptPrice: 0.02, completionPrice: 0, description: '' }],
  });
  reader = fakeReader(llm);
  reader.says = readerSays;
  reader.charge = 0.00001;
  const walking = vi.mocked(llm.decide).getMockImplementation()!;
  vi.mocked(llm.decide).mockImplementation(async (opts: any) => {
    if (!Object.keys(opts.questions).some((k) => k.startsWith('help_'))) return walking(opts);
    const answers = Object.fromEntries(opts.state.posts.map((p: { id: string; text: string }) => [`help_${p.id}`, { type: 'noul', noul: jevSays(p.text) }]));
    return { answers, model: 'typesafe/jev-1.14', usage: { inputTokens: 400, outputTokens: 10, costUsd: 0.00002 } };
  });
  const chatting = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts: any) => {
    if (!opts.system?.startsWith('You suggest search words')) return chatting(opts);
    return { model: opts.model, text: JSON.stringify({ words: ['ferry', 'crane'] }), usage: { inputTokens: 100, outputTokens: 20, costUsd: 0.00001 } };
  });
});

const call = async <T>(method: 'GET' | 'POST', url: string, payload?: object) => (await app.inject({ method, url, payload })).json() as T;

describe('the replay', () => {
  let selectionId: string;
  beforeAll(async () => {
    setWorld({ channels: { alpha: channel('9', 'alpha', 'Alpha') }, similar: { alpha: [] }, posts: { alpha: postsOfWorld(500, 1500) } });
    const project = db.createProject({
      name: 'Harbour',
      brief: { description: 'd', answers: [], keywords: [], topicStatement: 'harbour life', coverage: ['walls'], sections: ['What happened'], sourceNote: '', filterRules: [] },
      seeds: [{ tgId: '9', username: 'alpha', title: 'Alpha', participants: 50_000 }],
      settings: { depth: 1, lookbackHours: 720, postsPerChannel: 2000, maxChannelsTotal: 5, maxSimilarPerChannel: 5, language: 'en' },
    });
    selectionId = (await waitForRun(db, (await startRun(project.id)).runId, 120_000)).selectionId!;
  });

  let lastCheck = '';

  /** What the second model charges for a request. */
  let charge = 0.00001;

  /** A real check of the app, and the same with the replay from the same answers. */
  async function both(body: { seed: number; question?: string; selected?: number; leftOut?: number }, before?: import('../scripts/scopeMeasure/replay.js').Step) {
    const started = await call<{ runId: string; checkId: string }>('POST', `/api/selections/${selectionId}/scope-checks`, { ...QUESTION, ...body });
    expect((await waitForRun(db, started.runId, 120_000)).status).toBe('done');
    lastCheck = started.checkId;
    const real = (await call<{ check: ScopeCheckView }>('GET', `/api/scope-checks/${started.checkId}`)).check;
    const posts = scopeDb.postsOfSelection(selectionId);
    const byId = new Map(posts.map((p) => [p.postId, p]));
    const input = {
      posts,
      collectionId: db.selectionRecord(selectionId)!.collectionId,
      question: body.question ?? QUESTION.question,
      columns: [],
      limits: DEFAULT_LIMITS,
      words: ['ferry', 'crane'],
      prices: PRICES,
      charged: { words: 0.00001, jev: (_posts: number, requests: number) => 0.00002 * requests, reading: () => charge },
      probability: (id: number) => jevSays(byId.get(id)!.text),
      verdict: (id: number) => readerSays(byId.get(id)!.text),
    };
    const step = await replayModule.replayCheck(input, real.seed, body.selected !== undefined && body.leftOut !== undefined ? { selected: body.selected, leftOut: body.leftOut } : undefined, before, { offer: true });
    const offered = real.larger && { selected: real.larger.selected, leftOut: real.larger.leftOut, all: real.larger.all };
    expect(step.larger).toEqual(offered);
    return { real, step, input };
  }

  const numbers = (m: { selected: object; leftOut: object; share: object | null; results: string[] }) => ({ selected: m.selected, leftOut: m.leftOut, share: m.share, results: m.results });

  it('gives the same numbers as a check with the same seed and answers, and as a larger sample after it', async () => {
    const first = await both({ seed: 5 });
    expect(first.step.rows).toHaveLength(first.real.asked);
    expect(first.step.rows.filter((r) => r.reader !== null)).toHaveLength(first.real.reading!.read);
    expect(numbers(first.step.measurement)).toEqual(numbers(first.real.measurement));

    const second = await both({ seed: 5, selected: 450, leftOut: 1400 }, first.step);
    expect(second.step.rows).toHaveLength(second.real.asked);
    expect(second.step.rows.filter((r) => r.reader !== null)).toHaveLength(second.real.reading!.read);
    expect(numbers(second.step.measurement)).toEqual(numbers(second.real.measurement));
  });

  it('estimates a check with a person’s answers as the app does', async () => {
    // A question of its own: the app takes over answers of an earlier check of the same one.
    const { step } = await both({ seed: 7, question: 'Who speaks about the quay?' });
    const listed = (await call<{ check: ScopeCheckView }>('GET', `/api/scope-checks/${lastCheck}`)).check.toJudge!;
    expect(listed.length).toBeGreaterThan(1);
    const says = new Map(listed.map((p, i) => [p.postId, i % 2 === 0]));
    for (const [postId, matters] of says) await call('POST', `/api/scope-checks/${lastCheck}/posts/${postId}/answer`, { matters });
    const real = (await call<{ check: ScopeCheckView }>('GET', `/api/scope-checks/${lastCheck}`)).check;
    expect(real.measurement.judged).toBe(listed.length);

    const rows = step.rows.map((r) => (says.has(r.postId) ? { ...r, judged: says.get(r.postId)! } : r));
    const groups = { selected: real.measurement.selected.posts, leftOut: real.measurement.leftOut.posts };
    const { measurement } = replayModule.measured(DEFAULT_LIMITS, groups, step, rows, step.found, step.again);
    expect(numbers(measurement)).toEqual(numbers(real.measurement));
    for (const postId of says.keys()) await call('POST', `/api/scope-checks/${lastCheck}/posts/${postId}/answer`, { matters: null });
  });

  it('stops reading where a check does when the requests are dearer than estimated', async () => {
    reader.charge = charge = 0.004;
    const { step, real } = await both({ seed: 6, question: 'Who speaks about the pier?' });
    expect(step.stopped).toBe(true);
    expect(step.rows.filter((r) => r.reader !== null)).toHaveLength(real.reading!.read);
    expect(real.reading!.read).toBeLessThan(real.reading!.planned);
    expect(numbers(step.measurement)).toEqual(numbers(real.measurement));
  });

  it('writes down checks that give the stored tables back unchanged when they are estimated anew, from the first seed asked for', async () => {
    const { runReplay, merged } = await import('../scripts/scopeMeasure/run.js');
    const { reread } = await import('../scripts/scopeMeasure/checks.js');
    const collectionId = db.selectionRecord(selectionId)!.collectionId;
    const posts = scopeDb.postsOfSelection(selectionId);
    const past = new Map(posts.map((p) => [p.postId, p]));
    const question = { question: QUESTION.question, columns: [], seed: 5 };
    const selection = { label: 'a', posts };
    const answered = {
      probabilities: new Map(posts.map((p) => [p.postId, jevSays(p.text)])),
      verdicts: new Map(posts.filter((p) => jevSays(p.text) >= 0.05 || p.postId % 7 === 0).map((p) => [p.postId, readerSays(p.text)])),
      words: ['ferry', 'crane'],
      random: new Set(posts.filter((p) => jevSays(p.text) < 0.05 && p.postId % 7 === 0).map((p) => p.postId)),
      groupOf: () => 'all',
      hand: new Set<number>(),
      extra: false,
      jevUsdPerPost: 0.000001,
      wordsUsd: 0.00001,
      readingUsdPerPost: [0.000001],
    };
    const inputs = { selections: [selection], small: { ...selection, label: 'small', collectionId, past }, past, collectionId, plan: { question, question2: question } };
    const lines: import('../scripts/scopeMeasure/checks.js').Line[] = [];
    const parts = await runReplay(inputs as never, answered, answered, PRICES, { seeds: 2, firstSeed: 501, main: 'a', write: (l) => lines.push(l) });
    const report = merged([parts], 2);

    expect([...new Set(lines.filter((l) => l.kind !== 'first').map((l) => l.seed))].sort()).toEqual([501, 502]);
    expect(JSON.stringify(reread(report, JSON.parse(JSON.stringify(lines))))).toBe(JSON.stringify(report));
    expect(JSON.stringify(lines)).not.toMatch(/Statement|postId/);

    const { runLarger } = await import('../scripts/scopeMeasure/run.js');
    const larger = await runLarger(inputs as never, answered, PRICES, { seeds: 2, firstSeed: 501 });
    expect(larger.map((r) => `${r.unread} ${r.which}`)).toEqual(['drawn first', 'drawn offered', 'drawn every', 'none first', 'none offered', 'none every']);
    // With every post asked, all of them are.
    const { groupsOf } = await import('../src/server/scopeCheck/groups.js');
    const groups = groupsOf(posts);
    expect(larger[2]).toMatchObject({ checks: 2, asked: groups.selected.length + groups.leftOut.length });
    expect(larger[2]!.usd).toBeGreaterThan(larger[0]!.usd);
  });
});
