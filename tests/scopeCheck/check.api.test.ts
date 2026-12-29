import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from '../fixtures/bubble.js';
import { fakeReader, READER, type FakeReader } from '../helpers/fakeReader.js';
import { CHECK_LIMIT_USD, type ScopeCheckView, type ScopeEstimate, type ScopePostPage } from '../../src/shared/scopeCheck.js';
import { appOf, noCheck } from '../helpers/appOf.js';

/**
 * The scope check (#145). The main seam is the HTTP API with a fake model gateway: a made-up
 * collection in which it is known which posts match, and a Jev that answers from that knowledge.
 */

// A check now simulates its estimate and larger sample: on a busy machine that takes seconds.
vi.setConfig({ testTimeout: 60_000 });

fs.writeFileSync(
  process.env.CONFIG_PATH!,
  patchedConfig([
    ["readerModel: ''", 'readerModel: test/reader'],
    ["reconcilerModel: ''", 'reconcilerModel: test/reconciler'],
  ]),
);

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let app: FastifyInstance;
let secrets: typeof import('../../src/server/secrets.js');

type Ask = { model: string; state: { post_question?: string; posts: { id: string; text: string }[] }; questions: Record<string, { type: string; criteria: unknown }> };
let asks: Ask[] = [];
let reader: FakeReader;
/** A request whose posts hold this is refused by the endpoint. */
let breaks: ((ask: Ask) => boolean) | null = null;
let holds: Promise<void> | null = null;
/** What one request is charged. */
let charge = 0.0001;

const WORDS = 'harbour wall winter fisherman pier storm repair council boat tide ferry market bridge quay dredger lamp rope net crane'.split(' ');
const words = (n: number) => Array.from({ length: 25 }, (_, i) => WORDS[createHash('sha256').update(`${n}.${i}`).digest()[0]! % WORDS.length]).join(' ');

/**
 * The posts of one world: `kept` posts the walk keeps and `dropped` it drops, of which `matching` and
 * `missed` hold what the question asks for.
 */
interface Mix {
  kept: number;
  matching: number;
  dropped: number;
  missed: number;
  /** Further left-out posts that match and that Jev isn’t sure of. */
  unsure?: number;
}

let worlds = 0;
function world(mix: Mix): World {
  const seed = ++worlds;
  const posts = Array.from({ length: mix.kept + mix.dropped }, (_, i) => {
    const kept = i < mix.kept;
    const match = kept ? i < mix.matching : i - mix.kept < mix.missed + (mix.unsure ?? 0);
    const unsure = !kept && match && i - mix.kept >= mix.missed;
    return { text: `${kept ? '' : '[rel=0.05] '}${match ? '[match] ' : ''}${unsure ? '[unsure] ' : ''}Statement ${seed}-${i}: ${words(seed * 1000 + i)}.`, views: 1000 };
  });
  return { channels: { alpha: channel(`${seed}`, 'alpha', 'Alpha') }, similar: { alpha: [] }, posts: { alpha: posts } };
}

beforeAll(async () => {
  ({ db, llm, startRun } = await loadPipeline());
  const { registerRuns } = await import('../../src/server/api/runs.js');
  const { registerQuestions } = await import('../../src/server/questions/routes.js');
  const { registerScopeChecks } = await import('../../src/server/scopeCheck/routes.js');
  const { registerDeletion } = await import('../../src/server/api/deletion.js');
  app = appOf(registerRuns, registerQuestions(noCheck), registerScopeChecks, registerDeletion);
  secrets = await import('../../src/server/secrets.js');
  secrets.setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  vi.spyOn(llm, 'listModels').mockResolvedValue({
    chat: ['test/reader', 'test/reconciler', READER].map((id) => ({ id, name: id, contextLength: 100_000, promptPrice: 0.02, completionPrice: 0.1, description: '' })),
    decisions: [{ id: 'typesafe/jev-1.14', name: 'jev', contextLength: 100_000, promptPrice: 0.02, completionPrice: 0, description: '' }],
  });
  reader = fakeReader(llm);
  const walking = vi.mocked(llm.decide).getMockImplementation()!;
  vi.mocked(llm.decide).mockImplementation(async (opts: any) => {
    if (!Object.keys(opts.questions).some((k) => k.startsWith('help_'))) return walking(opts);
    asks.push(opts);
    await holds;
    if (breaks?.(opts)) throw new Error('refused on purpose');
    const answers = Object.fromEntries(
      (opts as Ask).state.posts.map((p) => [`help_${p.id}`, p.text.includes('[refused]') ? { type: 'refusal' } : { type: 'noul', noul: p.text.includes('[unsure]') ? 0.3 : p.text.includes('[match]') ? 0.9 : 0.1 }]),
    );
    return { answers, model: 'typesafe/jev-1.14', usage: { inputTokens: 400, outputTokens: 10, costUsd: charge } };
  });
});

beforeEach(() => {
  reader.reset();
  asks = [];
  breaks = null;
  holds = null;
  charge = 0.0001;
});

const call = async <T>(method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T & { error?: string } };
};

let projects = 0;
async function walked(mix: Mix) {
  setWorld(world(mix));
  const seed = db.createProject({
    name: `Harbour ${++projects}`,
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'harbour life', coverage: ['walls'], sections: ['What happened'], sourceNote: '', filterRules: [] },
    seeds: [{ tgId: `${worlds}`, username: 'alpha', title: 'Alpha', participants: 50_000 }],
    settings: { depth: 1, lookbackHours: 720, postsPerChannel: 2000, maxChannelsTotal: 5, maxSimilarPerChannel: 5, language: 'en' },
  });
  const run = await waitForRun(db, (await startRun(seed.id)).runId, 60_000);
  expect(run.status, run.error ?? '').toBe('done');
  return { selectionId: run.selectionId!, projectId: seed.id };
}

const QUESTION = { question: 'Who speaks about the wall?', columns: [{ name: 'Who', description: 'Who speaks', type: 'text', values: [] }] };

const view = async (checkId: string) => {
  const res = await call<{ check: ScopeCheckView }>('GET', `/api/scope-checks/${checkId}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.check;
};

async function start(selectionId: string, body: object = {}) {
  return call<{ runId: string; checkId: string }>('POST', `/api/selections/${selectionId}/scope-checks`, { ...QUESTION, ...body });
}

async function checked(selectionId: string, body: object = {}) {
  const res = await start(selectionId, body);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  const run = await waitForRun(db, res.body.runId);
  return { ...res.body, run, check: await view(res.body.checkId) };
}

describe('a scope check', () => {
  let selectionId: string;
  let projectId: string;
  beforeAll(async () => {
    ({ selectionId, projectId } = await walked({ kept: 40, matching: 36, dropped: 40, missed: 2 }));
  });

  it('asks one yes-or-no question about every post of small groups and says that the question fits', async () => {
    const { run, check } = await checked(selectionId);
    expect(run).toMatchObject({ status: 'done', kind: 'scope_check', selectionId });
    expect(run.stats.cost.totalUsd).toBeGreaterThan(0);
    expect(run.stats.cost.jevCalls).toBe(asks.length);
    expect(run.stats.scopeCheckId).toBe(check.id);
    expect(check).toMatchObject({
      status: 'done',
      error: null,
      costUsd: run.stats.cost.totalUsd,
      postQuestion: 'Would this post help to answer the question “Who speaks about the wall?”? The answer should also note: Who speaks.',
      ownQuestion: false,
      asked: 80,
      answered: 80,
      smaller: false,
      notSampled: { total: 0, nearDuplicates: 0, noText: 0, other: 0 },
      measurement: {
        state: 'measured',
        results: ['fits'],
        // Every post was asked, and the reader read some of each band: the point is what matches.
        selected: { posts: 40, asked: 40, answered: 40, matching: 36, point: 36 },
        leftOut: { posts: 40, asked: 40, answered: 40, matching: 2, point: 2 },
        share: { point: 36 / 38 },
      },
      reading: { model: READER, note: null },
      larger: null,
    });
    for (const ask of asks) {
      expect(ask.state.post_question).toBe(check.postQuestion);
      expect(Object.keys(ask.questions).every((k) => /^help_p\d+$/.test(k))).toBe(true);
      expect(Object.keys(ask.questions)).toHaveLength(ask.state.posts.length);
      expect(Object.values(ask.questions)[0]!.type).toBe('noul');
    }
    // The reader's range is around the point: it can be wrong itself.
    const { selected, share } = check.measurement;
    expect(selected.low).toBeLessThan(36);
    expect(selected.high).toBeGreaterThanOrEqual(36);
    expect(share!.low).toBeGreaterThanOrEqual(0.8);
    expect(reader.asks.length).toBeGreaterThan(0);
    // It changes nothing and is no analysis.
    expect((await call<{ analyses: unknown[] }>('GET', `/api/selections/${selectionId}/analyses`)).body.analyses).toEqual([]);
  });

  it('is given back without a request when asked again, also after a column was renamed', async () => {
    const again = await start(selectionId);
    expect(again.status).toBe(200);
    const renamed = await start(selectionId, { columns: [{ ...QUESTION.columns[0], name: 'Speaker' }] });
    expect(renamed.status).toBe(200);
    expect(renamed.body.checkId).toBe(again.body.checkId);
    expect(asks).toEqual([]);
  });

  it('asks again for a question for the posts of the user’s own, and finds the check of each', async () => {
    const own = 'Would this post help to answer who is angry about the wall?';
    const { check } = await checked(selectionId, { postQuestion: own });
    expect(check).toMatchObject({ postQuestion: own, ownQuestion: true });
    const find = (body: object) => call<{ check: ScopeCheckView; matches: boolean }>('POST', `/api/selections/${selectionId}/scope-checks/find`, body);
    expect((await find({ ...QUESTION, postQuestion: own })).body).toMatchObject({ matches: true, check: { id: check.id } });
    const plain = (await find(QUESTION)).body;
    expect(plain.matches).toBe(true);
    const earlier = (await find({ question: 'Something else?', columns: [] })).body;
    expect(earlier.matches).toBe(false);
    expect(earlier.check).not.toBeNull();
  });

  it('serves the asked posts, the most probable first, filtered by group and by match', async () => {
    const found = (await call<{ check: ScopeCheckView }>('POST', `/api/selections/${selectionId}/scope-checks/find`, QUESTION)).body.check;
    const page = async (query: string) => (await call<ScopePostPage>('GET', `/api/scope-checks/${found.id}/posts${query}`)).body;
    const all = await page('');
    expect(all.total).toBe(80);
    expect(all.posts).toHaveLength(50);
    expect(all.posts[0]).toMatchObject({ probability: 0.9, matches: true, channel: 'Alpha', url: expect.stringContaining('t.me'), date: expect.any(Number), text: expect.stringContaining('[match]') });
    // Also those the second model didn't read: then Jev's answer says it.
    expect(all.posts.filter((p) => p.matches === null)).toEqual([]);
    expect((await page('?group=left_out&match=yes')).total).toBe(2);
    expect((await page('?group=selected&match=no')).total).toBe(4);
    expect((await page('?page=2')).posts).toHaveLength(30);
  });

  it('keeps its run in the lists, with what it cost, and the selection is not one it made', async () => {
    const runs = (await call<{ runs: { kind: string; selectionId: string }[] }>('GET', `/api/runs?projectId=${projectId}`)).body.runs;
    expect(runs.filter((r) => r.kind === 'scope_check')).toHaveLength(2);
    const goes = (await call<{ list: { selections: { runId: string }[] } }>('GET', `/api/selections/${selectionId}/deletion`)).body.list;
    expect(runs.map((r) => r.kind)).toContain('walk');
    expect(db.getRun(goes.selections[0]!.runId)!.kind).toBe('walk');
  });
});

describe('the four results and the one that isn’t sure', () => {
  it.each([
    ['may miss some', { kept: 60, matching: 40, dropped: 60, missed: 20 }, ['may_miss']],
    ['made for something else', { kept: 30, matching: 5, dropped: 40, missed: 30 }, ['other']],
    ['too little in the collection', { kept: 30, matching: 3, dropped: 30, missed: 4 }, ['too_little']],
  ] as const)('says %s when every post was asked', async (_, mix, results) => {
    const { selectionId } = await walked(mix);
    expect((await checked(selectionId)).check.measurement.results).toEqual(results);
  });

  it('does not know when the range crosses a border, offers a larger sample and takes over the answers', async () => {
    const { selectionId } = await walked({ kept: 60, matching: 50, dropped: 200, missed: 2 });
    const small = await checked(selectionId, { selected: 20, leftOut: 20, seed: 7 });
    expect(small.check.measurement.results.length).toBeGreaterThan(1);
    expect(small.check.larger).toMatchObject({ leftOut: expect.any(Number), costUsd: expect.any(Number) });
    expect(small.check.larger!.leftOut).toBeGreaterThan(20);
    // The price of the offer is that of these sizes, with what the second model reads.
    const { selected, leftOut, costUsd } = small.check.larger!;
    const same = await call<{ estimate: ScopeEstimate }>('POST', `/api/selections/${selectionId}/scope-checks/estimate`, { ...QUESTION, selected, leftOut });
    expect(costUsd).toBeCloseTo(same.body.estimate.costUsd!, 10);
    asks = [];
    const larger = await checked(selectionId, { selected: 60, leftOut: 200 });
    expect(larger.check.seed).toBe(7);
    // Only the posts that the smaller one didn't have.
    const further = larger.check.asked - small.check.asked;
    expect(further).toBeGreaterThan(60);
    expect(asks.flatMap((a) => a.state.posts)).toHaveLength(further);
    expect(larger.run.stats.estimate).toMatchObject({ posts: further, reused: small.check.asked });
    expect(larger.check.measurement.results).toEqual(['fits']);
    // The finished smaller one didn't change.
    expect((await view(small.checkId)).measurement).toEqual(small.check.measurement);
    // The same small sizes are now answered by the larger one.
    asks = [];
    expect((await start(selectionId, { leftOut: 15 })).status).toBe(200);
    expect(asks).toEqual([]);
  });

  it('still shows the finished check after its larger sample was cancelled', async () => {
    const { selectionId } = await walked({ kept: 40, matching: 30, dropped: 200, missed: 8 });
    const small = await checked(selectionId, { selected: 40, leftOut: 30, seed: 7 });
    let free = () => {};
    holds = new Promise<void>((resolve) => (free = resolve));
    const larger = await start(selectionId, { selected: 40, leftOut: 200 });
    const find = async () => (await call<{ check: ScopeCheckView; matches: boolean }>('POST', `/api/selections/${selectionId}/scope-checks/find`, QUESTION)).body;
    expect((await find()).check.id).toBe(larger.body.checkId);
    await call('POST', `/api/runs/${larger.body.runId}/cancel`);
    free();
    await waitForRun(db, larger.body.runId);
    expect(await find()).toMatchObject({ matches: true, check: { id: small.checkId, status: 'done' } });
  });

  it('draws the same posts again for a seed', async () => {
    const { selectionId } = await walked({ kept: 30, matching: 10, dropped: 100, missed: 5 });
    await checked(selectionId, { selected: 5, leftOut: 20, seed: 11 });
    const first = asks.flatMap((a) => a.state.posts.map((p) => p.text)).sort();
    asks = [];
    await checked(selectionId, { selected: 5, leftOut: 20, seed: 11, postQuestion: 'Would this post help to answer anything?' });
    expect(asks.flatMap((a) => a.state.posts.map((p) => p.text)).sort()).toEqual(first);
    expect(first).toHaveLength(25);
  });
});

describe('the second model that reads after Jev', () => {
  const postsOf = (selectionId: string, query = '') =>
    checked(selectionId).then(async ({ check }) => ({ check, page: (await call<ScopePostPage>('GET', `/api/scope-checks/${check.id}/posts${query}`)).body }));
  const read = () => reader.asks.flat().map((p) => p.text);

  it('confirms what Jev wasn’t sure of, so that it counts', async () => {
    const { selectionId } = await walked({ kept: 40, matching: 30, dropped: 60, missed: 0, unsure: 20 });
    const { check, page } = await postsOf(selectionId, '?group=left_out&match=differ');
    // Jev’s own threshold would call none of the twenty matching.
    expect(check.measurement.leftOut.point).toBe(20);
    expect(check.reading).toMatchObject({ model: READER, note: null, limited: false });
    expect(check.reading!.read).toBe(read().length);
    expect(page.total).toBe(20);
    expect(page.posts[0]).toMatchObject({ probability: 0.3, reader: true, matches: true });
    // Each is read once, and asked the question Jev was asked.
    expect(new Set(read()).size).toBe(read().length);
  });

  it('gives the ways out the same verdict, each post standing for its band', async () => {
    const { selectionId } = await walked({ kept: 40, matching: 30, dropped: 60, missed: 0, unsure: 20 });
    reader.says = (text) => text.includes('[unsure]');
    const { check } = await checked(selectionId);
    const { foundPosts } = await import('../../src/server/scopeCheck/found.js');
    const { checkRecord } = await import('../../src/server/db/scopeChecks.js');
    const found = foundPosts(checkRecord(check.id)!);
    // Jev’s own threshold would find none of the twenty, and the second model refuses what Jev was sure of.
    expect(found.filter((f) => f.group === 'left_out')).toHaveLength(20);
    const stands = (group: string) => found.filter((f) => f.group === group).reduce((n, f) => n + f.stands, 0);
    expect(stands('left_out')).toBeCloseTo(check.measurement.leftOut.point!, 5);
    expect(stands('selected')).toBe(0);
  });

  it('reads fewer when it is dear, and never goes over the limit of a check', async () => {
    const { selectionId } = await walked({ kept: 40, matching: 30, dropped: 200, missed: 0, unsure: 60 });
    reader.charge = 0.012;
    const { run, check } = await checked(selectionId);
    expect(run.status).toBe('done');
    expect(run.stats.cost.totalUsd).toBeLessThanOrEqual(CHECK_LIMIT_USD);
    expect(check.reading).toMatchObject({ limited: true });
    expect(check.reading!.read).toBeGreaterThan(0);
    expect(check.reading!.read).toBeLessThan(check.reading!.planned);
  });

  it('ends with what Jev said and a wider range when the model is down, and reads alone the next time', async () => {
    const mix = { kept: 40, matching: 30, dropped: 60, missed: 0, unsure: 20 };
    const { selectionId } = await walked(mix);
    reader.down = true;
    const down = await checked(selectionId);
    expect(down.run.status).toBe('done');
    expect(down.check.reading).toMatchObject({ read: 0, note: 'failed' });
    const without = down.check.measurement;
    // Only what the measured shares allow for stands there, not the twenty.
    expect(without.leftOut.point).toBeLessThan(10);
    reader.down = false;
    asks = [];
    reader.asks = [];
    const again = await checked(selectionId);
    expect(again.checkId).not.toBe(down.checkId);
    expect(asks).toEqual([]);
    const withIt = again.check.measurement;
    expect(withIt.leftOut.point).toBe(20);
    expect(without.share!.high - without.share!.low).toBeGreaterThan(withIt.share!.high - withIt.share!.low);
  });

  it('keeps what was read when half of its requests fail, and says how many got no answer', async () => {
    const { selectionId } = await walked({ kept: 40, matching: 30, dropped: 200, missed: 0, unsure: 60 });
    let requests = 0;
    reader.fails = () => ++requests % 2 === 0;
    const { run, check } = await checked(selectionId);
    expect(run.status).toBe('done');
    expect(check.reading).toMatchObject({ note: null, limited: false });
    expect(check.reading!.read).toBeGreaterThan(0);
    expect(check.reading!.read).toBeLessThan(check.reading!.planned);
    // A larger sample or the same again asks only about what has no answer.
    const had = new Set(reader.asks.flat().map((p) => p.text));
    expect(had.size).toBe(check.reading!.planned);
  });

  it('says why no second model read when Jev alone took all of the limit', async () => {
    const { selectionId } = await walked({ kept: 40, matching: 30, dropped: 200, missed: 0 });
    charge = CHECK_LIMIT_USD;
    const { check } = await checked(selectionId);
    expect(reader.asks).toEqual([]);
    expect(check.reading).toMatchObject({ read: 0, limited: true, note: null });
  });

  it('is left out when it is switched off', async () => {
    const before = fs.readFileSync(process.env.CONFIG_PATH!, 'utf8');
    const { loadConfig } = await import('../../src/server/config.js');
    fs.writeFileSync(process.env.CONFIG_PATH!, before.replace('secondReader: true', 'secondReader: false'));
    loadConfig();
    try {
      const { selectionId } = await walked({ kept: 20, matching: 18, dropped: 20, missed: 1 });
      const { check } = await checked(selectionId);
      expect(reader.asks).toEqual([]);
      expect(check.reading).toMatchObject({ read: 0, note: 'off' });
    } finally {
      fs.writeFileSync(process.env.CONFIG_PATH!, before);
      loadConfig();
    }
  });
});

describe('when requests fail', () => {
  it('makes the sample smaller and the range knows it', async () => {
    const { selectionId } = await walked({ kept: 40, matching: 30, dropped: 100, missed: 10 });
    let requests = 0;
    breaks = () => ++requests === 1;
    const { run, check } = await checked(selectionId, { seed: 3 });
    expect(run.status).toBe('done');
    const m = check.measurement;
    expect(m.state).toBe('measured');
    expect(m.selected.answered + m.leftOut.answered).toBeLessThan(140);
    expect(m.leftOut.high + m.selected.high - m.leftOut.low - m.selected.low).toBeGreaterThan(0);
  });

  it('says not measured when too many fail, and asks only the failed ones again', async () => {
    const { selectionId } = await walked({ kept: 40, matching: 30, dropped: 100, missed: 10 });
    let requests = 0;
    breaks = () => ++requests > 1;
    const bad = await checked(selectionId, { seed: 3 });
    expect(bad.check.measurement).toMatchObject({ state: 'not_measured', results: [] });
    const answered = bad.check.answered;
    breaks = null;
    asks = [];
    const good = await checked(selectionId);
    expect(asks.flatMap((a) => a.state.posts)).toHaveLength(good.check.asked - answered);
    expect(good.check.measurement.state).toBe('measured');
  });

  it('is a failed check when no request got an answer', async () => {
    const { selectionId } = await walked({ kept: 10, matching: 5, dropped: 10, missed: 1 });
    breaks = () => true;
    const res = await start(selectionId);
    const run = await waitForRun(db, res.body.runId);
    expect(run.status).toBe('failed');
    expect(await view(res.body.checkId)).toMatchObject({ status: 'failed', error: expect.stringContaining('every request failed') });
    breaks = null;
    asks = [];
    const again = await start(selectionId);
    expect(again.status).toBe(202);
    // Left running, it would ask the fake of the next test.
    await waitForRun(db, again.body.runId);
  });

  it('takes a post that Jev refused as one without an answer', async () => {
    const { selectionId } = await walked({ kept: 10, matching: 5, dropped: 10, missed: 1 });
    vi.mocked(llm.decide).mockImplementationOnce(async (opts: any) => ({
      answers: Object.fromEntries(opts.state.posts.map((p: { id: string }, i: number) => [`help_${p.id}`, i === 0 ? { type: 'refusal' } : { type: 'noul', noul: 0.1 }])),
      model: 'typesafe/jev-1.14',
      usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 },
    }));
    const { check } = await checked(selectionId);
    expect(check.asked - check.answered).toBe(1);
    expect(check.measurement.selected.refused + check.measurement.leftOut.refused).toBe(1);
  });

  it('offers to ask the rest again, not a larger sample, when it was not measured', async () => {
    const { selectionId } = await walked({ kept: 30, matching: 20, dropped: 150, missed: 10 });
    let requests = 0;
    breaks = () => ++requests > 1;
    const { check } = await checked(selectionId, { selected: 30, leftOut: 60, seed: 3 });
    expect(check.measurement.state).toBe('not_measured');
    expect(check.larger).toBeNull();
  });
});

describe('the check never holds the analysis up', () => {
  const ask = (selectionId: string) => call<{ runId: string }>('POST', `/api/selections/${selectionId}/analyses`, { question: 'Who speaks about the wall?', columns: [] });

  it.each(['running', 'failed', 'cancelled', 'bad result'])('starts the analysis with a %s check', async (state) => {
    const { selectionId } = await walked({ kept: 10, matching: 1, dropped: 40, missed: 30 });
    let free = () => {};
    if (state === 'running' || state === 'cancelled') holds = new Promise<void>((resolve) => (free = resolve));
    if (state === 'failed') breaks = () => true;
    const started = await start(selectionId);
    expect(started.status).toBe(202);
    if (state === 'cancelled') {
      await call('POST', `/api/runs/${started.body.runId}/cancel`);
      free();
    }
    if (state !== 'running') await waitForRun(db, started.body.runId);
    const status = (await view(started.body.checkId)).status;
    expect(status).toBe(state === 'bad result' ? 'done' : state);
    const analysis = await ask(selectionId);
    expect(analysis.status, JSON.stringify(analysis.body)).toBe(202);
    free();
    await waitForRun(db, started.body.runId);
    await waitForRun(db, analysis.body.runId);
  });
});

describe('starting', () => {
  it('gives one check for two starts at once', async () => {
    const { selectionId } = await walked({ kept: 10, matching: 5, dropped: 10, missed: 1 });
    let free = () => {};
    holds = new Promise<void>((resolve) => (free = resolve));
    const [a, b] = await Promise.all([start(selectionId), start(selectionId)]);
    expect([a.status, b.status].sort()).toEqual([200, 202]);
    expect(a.body.checkId).toBe(b.body.checkId);
    free();
    await waitForRun(db, a.body.runId);
    expect(db.listRuns().filter((r) => r.kind === 'scope_check' && r.selectionId === selectionId)).toHaveLength(1);
  });

  it('shows the estimate with its cost before the start', async () => {
    const { selectionId } = await walked({ kept: 10, matching: 5, dropped: 20, missed: 1 });
    const res = await call<{ estimate: ScopeEstimate }>('POST', `/api/selections/${selectionId}/scope-checks/estimate`, QUESTION);
    expect(res.body.estimate).toMatchObject({ selected: 10, leftOut: 20, posts: 30, reused: 0, blocked: null, smaller: false });
    expect(res.body.estimate.costUsd).toBeGreaterThan(0);
    expect(asks).toEqual([]);
  });

  it('stops asking before it costs more than the limit, when Jev is dearer than its price said', async () => {
    const { selectionId } = await walked({ kept: 100, matching: 50, dropped: 500, missed: 5 });
    charge = 0.004;
    const { run, check } = await checked(selectionId);
    expect(run.stats.cost.totalUsd).toBeLessThanOrEqual(CHECK_LIMIT_USD);
    expect(check.answered).toBeGreaterThan(0);
    expect(check.answered).toBeLessThan(check.asked);
    expect(db.listEvents(run.id).some((e) => e.message.includes('0.03 USD'))).toBe(true);
    // A size the user asked for was shown with its cost and is asked whole.
    const { run: larger, check: whole } = await checked(selectionId, { selected: 100, leftOut: 500, postQuestion: 'Would this post help to answer it?' });
    expect(whole.answered).toBe(whole.asked);
    expect(larger.stats.cost.totalUsd).toBeGreaterThan(CHECK_LIMIT_USD);
  });

  it('refuses with a sentence', async () => {
    const { selectionId } = await walked({ kept: 10, matching: 5, dropped: 10, missed: 1 });
    expect(await start(selectionId, { question: '  ' })).toMatchObject({ status: 400, body: { error: expect.stringContaining('question') } });
    expect(await start('sel_nothing')).toMatchObject({ status: 404 });
    for (const route of ['find', 'auto']) expect(await call('POST', `/api/selections/sel_nothing/scope-checks/${route}`, QUESTION), route).toMatchObject({ status: 404 });
    expect(await start(selectionId, { leftOut: 1.5 })).toMatchObject({ status: 400 });
    /** Why the form's button can't be used. */
    const blocked = async () => (await call<{ estimate: ScopeEstimate }>('POST', `/api/selections/${selectionId}/scope-checks/estimate`, QUESTION)).body.estimate.blocked;
    secrets.setSecret('llm.apiKey', null);
    expect(await start(selectionId)).toMatchObject({ status: 400, body: { error: expect.stringContaining('OpenRouter key') } });
    expect(await blocked()).toContain('OpenRouter key');
    secrets.setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
    const { getConfig } = await import('../../src/server/config.js');
    getConfig().jev.enabled = false;
    try {
      expect(await start(selectionId)).toMatchObject({ status: 400, body: { error: expect.stringContaining('Jev is switched off') } });
      expect(await blocked()).toContain('Jev is switched off');
    } finally {
      getConfig().jev.enabled = true;
    }
    db.getDb().prepare("UPDATE selections SET status = 'being_made' WHERE id = ?").run(selectionId);
    expect(await start(selectionId)).toMatchObject({ status: 400, body: { error: expect.stringContaining('being made') } });
    expect(asks).toEqual([]);
  });

  it('refuses a selection chosen from findings and says why', async () => {
    const { selectionId } = await walked({ kept: 10, matching: 5, dropped: 10, missed: 1 });
    const row = db.getDb().prepare('SELECT snapshot FROM selections WHERE id = ?').get(selectionId) as { snapshot: string };
    const snapshot = JSON.parse(row.snapshot);
    snapshot.version = 3;
    snapshot.startedFrom = { origin: 'recorded', recorded: { selectionId: 'sel_x', analysisId: 'ana_x', question: 'q', chosen: 'marked', filter: '', filterWords: '', findings: 1, posts: 1, withoutPost: 0, excludedLeftOut: 0 } };
    db.getDb().prepare('UPDATE selections SET snapshot = ? WHERE id = ?').run(JSON.stringify(snapshot), selectionId);
    expect(await start(selectionId)).toMatchObject({ status: 400, body: { error: expect.stringContaining('chosen from findings') } });
  });

  it('works for a selection that left nothing out, and names what is not sampled', async () => {
    const { selectionId } = await walked({ kept: 40, matching: 36, dropped: 0, missed: 0 });
    const { check } = await checked(selectionId);
    expect(check.measurement).toMatchObject({ results: ['fits'], leftOut: { posts: 0, asked: 0 } });
  });
});

describe('deletion and a stopped server', () => {
  it('goes with its selection, and a running one keeps it from being deleted', async () => {
    const { selectionId } = await walked({ kept: 10, matching: 5, dropped: 10, missed: 1 });
    let free = () => {};
    holds = new Promise<void>((resolve) => (free = resolve));
    const started = await start(selectionId);
    const listed = async () => (await call<{ inUse: unknown; token: string; list: { scopeChecks?: number } }>('GET', `/api/selections/${selectionId}/deletion`)).body;
    expect((await listed()).inUse).toMatchObject({ runId: started.body.runId, kind: 'scope_check' });
    free();
    await waitForRun(db, started.body.runId);
    const now = await listed();
    expect(now).toMatchObject({ inUse: null, list: { scopeChecks: 1 } });
    expect((await call('DELETE', `/api/selections/${selectionId}`, { token: now.token })).status).toBe(200);
    expect((await call('GET', `/api/scope-checks/${started.body.checkId}`)).status).toBe(404);
    const count = (table: string) => (db.getDb().prepare(`SELECT count(*) AS n FROM ${table} WHERE ${table === 'scope_checks' ? 'id' : 'check_id'} = ?`).get(started.body.checkId) as { n: number }).n;
    expect([count('scope_checks'), count('scope_check_posts')]).toEqual([0, 0]);
  });

  it('is failed when the server stopped during it', async () => {
    const { selectionId } = await walked({ kept: 10, matching: 5, dropped: 10, missed: 1 });
    let free = () => {};
    holds = new Promise<void>((resolve) => (free = resolve));
    const started = await start(selectionId);
    (await import('../../src/server/atStart.js')).failInterruptedRuns();
    expect(await view(started.body.checkId)).toMatchObject({ status: 'failed', error: 'The server stopped during this run.' });
    free();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect((await view(started.body.checkId)).answered).toBe(0);
  });
});

// Last in the file: each walk changes the invented posts of the ones after it.
describe('what a finished check shows of its reading', () => {
  it('counts the posts read, those under 0.05 among them, and marks the examples the second model confirmed', async () => {
    const { selectionId } = await walked({ kept: 40, matching: 30, dropped: 60, missed: 6, unsure: 20 });
    const { checkId, check } = await checked(selectionId);
    expect(check.reading).toMatchObject({ costKnown: true });
    expect(check.examples[0]).toMatchObject({ second: true });
    const d = (await import('../../src/server/sqlite.js')).getDb();
    const under = d.prepare("SELECT post_id AS id FROM scope_check_posts WHERE check_id = ? AND stratum = 'left_out' AND place IS NOT NULL ORDER BY post_id LIMIT 5").all(checkId) as { id: number }[];
    under.forEach(({ id }, i) => d.prepare('UPDATE scope_check_posts SET probability = 0.01, reader = ? WHERE check_id = ? AND post_id = ?').run(i < 2 ? 0 : null, checkId, id));
    (await import('../../src/server/scopeCheck/view.js')).forgetView(checkId);
    const read = d.prepare('SELECT count(*) AS n FROM scope_check_posts WHERE check_id = ? AND reader IS NOT NULL').get(checkId) as { n: number };
    expect((await view(checkId)).reading).toMatchObject({ read: read.n, underPosts: 5, underRead: 2 });
  });

  it('is of all posts of a selection that was still being made when the form first asked', async () => {
    const { selectionId } = await walked({ kept: 10, matching: 5, dropped: 10, missed: 1 });
    const estimate = () => call<{ estimate: ScopeEstimate }>('POST', `/api/selections/${selectionId}/scope-checks/estimate`, { ...QUESTION, words: [] });
    const d = db.getDb();
    // Its posts come only at the end.
    d.prepare('CREATE TEMP TABLE late_posts AS SELECT * FROM selection_posts WHERE selection_id = ?').run(selectionId);
    d.prepare('DELETE FROM selection_posts WHERE selection_id = ?').run(selectionId);
    d.prepare("UPDATE selections SET status = 'being_made' WHERE id = ?").run(selectionId);
    expect(await estimate()).toMatchObject({ status: 400, body: { error: expect.stringContaining('being made') } });
    d.exec('INSERT INTO selection_posts SELECT * FROM late_posts; DROP TABLE late_posts');
    d.prepare("UPDATE selections SET status = 'finished' WHERE id = ?").run(selectionId);
    expect((await estimate()).body.estimate).toMatchObject({ selected: 10, leftOut: 10 });
  });
});
