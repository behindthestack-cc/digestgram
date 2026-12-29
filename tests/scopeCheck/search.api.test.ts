import { fakeReader, READER, type FakeReader } from '../helpers/fakeReader.js';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from '../fixtures/bubble.js';
import { LlmError } from '../../src/server/llm.js';
import { withPaidUsage } from '../../src/server/usage.js';
import { CHECK_LIMIT_USD, type ScopeCheckView, type ScopeEstimate, type ScopePostPage } from '../../src/shared/scopeCheck.js';
import { appOf } from '../helpers/appOf.js';

/**
 * The search of a scope check (#146): a fake model suggests words, the search counts them, and Jev is
 * asked about the left-out posts that hold one.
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

type Ask = { state: { posts: { id: string; text: string }[] } };
type Chat = { model: string; system?: string; user: string; maxTokens?: number; reasoningEffort?: string; oneTry?: boolean; attempts?: number };
let asks: Ask[] = [];
let suggestions: Chat[] = [];
/** What the fake reader answers to a request for words. */
let suggest: () => string;
let jevCharge = 0.0001;
let chatPrice = 0.1;
let jevPrice = 0.02;
let holds: Promise<void> | null = null;
/** Posts with one of these get this answer instead: Jev refuses them, or their request fails. */
let refuses: string | null = null;
let breaks: string | null = null;

const WORDS = 'harbour wall winter fisherman pier storm repair council boat tide ferry market bridge quay dredger lamp rope net crane'.split(' ');
/** Words of the post's own, so that no two posts are taken for near-duplicates. */
const own = (n: number) => createHash('sha512').update(`own ${n}`).digest('hex').replace(/[0-9]/g, (d) => 'ghijklmnop'[Number(d)]!).match(/.{6}/g)!.join(' ');
const filler = (n: number) => Array.from({ length: 6 }, (_, i) => WORDS[createHash('sha256').update(`${n}.${i}`).digest()[0]! % WORDS.length]).join(' ');

/** A post: whether the selection keeps it, whether it matches, and what else it says. */
interface Post {
  kept?: boolean;
  match?: boolean;
  says?: string;
}

const many = (n: number, post: Post = {}): Post[] => Array.from({ length: n }, () => post);

let worlds = 0;
function world(list: Post[]): World {
  const seed = ++worlds;
  const posts = list.map((p, i) => ({
    text: `${p.kept ? '' : '[rel=0.05] '}${p.match ? '[match] ' : ''}Statement ${seed}-${i}: ${p.says ?? ''} ${filler(seed * 1000 + i)} ${own(seed * 1000 + i)}.`,
    views: 1000,
  }));
  return { channels: { alpha: channel(`${seed}`, 'alpha', 'Alpha') }, similar: { alpha: [] }, posts: { alpha: posts } };
}

let reader: FakeReader;
beforeAll(async () => {
  ({ db, llm, startRun } = await loadPipeline());
  const { registerScopeChecks } = await import('../../src/server/scopeCheck/routes.js');
  app = appOf(registerScopeChecks);
  (await import('../../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  vi.spyOn(llm, 'listModels').mockImplementation(async () => ({
    chat: ['test/reader', 'test/reconciler', READER].map((id) => ({ id, name: id, contextLength: 100_000, promptPrice: chatPrice, completionPrice: chatPrice * 4, description: '' })),
    decisions: [{ id: 'typesafe/jev-1.14', name: 'jev', contextLength: 100_000, promptPrice: jevPrice, completionPrice: 0, description: '' }],
  }));
  reader = fakeReader(llm);
  const walking = vi.mocked(llm.decide).getMockImplementation()!;
  vi.mocked(llm.decide).mockImplementation(async (opts: any) => {
    if (!Object.keys(opts.questions).some((k) => k.startsWith('help_'))) return walking(opts);
    asks.push(opts);
    await holds;
    const { posts } = (opts as Ask).state;
    if (breaks && posts.some((p) => p.text.includes(breaks!))) throw new Error('the request failed');
    const answers = Object.fromEntries(
      posts.map((p) => [`help_${p.id}`, refuses && p.text.includes(refuses) ? { type: 'refusal', refusal: 'no' } : { type: 'noul', noul: p.text.includes('[unsure]') ? 0.3 : p.text.includes('[match]') ? 0.9 : 0.1 }]),
    );
    return { answers, model: 'typesafe/jev-1.14', usage: { inputTokens: 400, outputTokens: 10, costUsd: jevCharge } };
  });
  const chatting = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts: any) => {
    if (!opts.system?.startsWith('You suggest search words')) return chatting(opts);
    suggestions.push(opts);
    return { model: opts.model, text: suggest(), usage: { inputTokens: 900, outputTokens: 300, costUsd: 0.0007 } };
  });
});

const suggesting = (...words: string[]) => (suggest = () => JSON.stringify({ words }));

beforeEach(() => {
  reader.reset();
  asks = [];
  suggestions = [];
  suggesting('kestrel');
  jevCharge = 0.0001;
  chatPrice = 0.1;
  jevPrice = 0.02;
  holds = null;
  refuses = breaks = null;
});

const call = async <T>(method: 'GET' | 'POST', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T & { error?: string } };
};

let projects = 0;
async function walked(posts: Post[], scopeCheck?: { leftOut: number }) {
  setWorld(world(posts));
  const seed = db.createProject({
    name: `Search ${++projects}`,
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'harbour life', coverage: ['walls'], sections: ['What happened'], sourceNote: '', filterRules: [] },
    seeds: [{ tgId: `${worlds}`, username: 'alpha', title: 'Alpha', participants: 50_000 }],
    settings: { depth: 1, lookbackHours: 720, postsPerChannel: 2000, maxChannelsTotal: 5, maxSimilarPerChannel: 5, language: 'en', scopeCheck },
  });
  const run = await waitForRun(db, (await startRun(seed.id)).runId, 60_000);
  expect(run.status, run.error ?? '').toBe('done');
  return run.selectionId!;
}

const QUESTION = { question: 'Who saw a bird of prey?', columns: [{ name: 'Who', description: 'Who speaks', type: 'text', values: [] }] };

const view = async (checkId: string) => (await call<{ check: ScopeCheckView }>('GET', `/api/scope-checks/${checkId}`)).body.check;
const start = (selectionId: string, body: object = {}) =>
  call<{ runId: string; checkId: string }>('POST', `/api/selections/${selectionId}/scope-checks`, { ...QUESTION, ...body });

async function checked(selectionId: string, body: object = {}) {
  const res = await start(selectionId, body);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  const run = await waitForRun(db, res.body.runId);
  expect(run.status, run.error ?? '').toBe('done');
  return { ...res.body, run, check: await view(res.body.checkId) };
}

const sent = () => asks.flatMap((a) => a.state.posts.map((p) => p.text));
const word = (check: ScopeCheckView, w: string) => check.search!.words.find((x) => x.word === w)!;

/** 20 selected posts, 4 of them matching; 300 left out, 6 of them about the rare bird. */
const rare = () => [
  ...many(4, { kept: true, match: true }),
  ...many(16, { kept: true }),
  ...many(6, { match: true, says: 'A Kestrel above the pier.' }),
  ...many(294),
];
const SMALL = { selected: 20, leftOut: 30, seed: 5 };

describe('the search of a scope check', () => {
  let selectionId: string;
  beforeAll(async () => {
    selectionId = await walked(rare());
  });

  it('asks the cheap reader once for words, with the question and pieces of posts of the whole collection', async () => {
    const { run, check } = await checked(selectionId, SMALL);
    expect(suggestions).toHaveLength(1);
    const [request] = suggestions;
    expect(request).toMatchObject({ model: 'test/reader', reasoningEffort: 'low', maxTokens: 2000, oneTry: true, attempts: 1 });
    const data = JSON.parse(request!.user) as { question: string; posts: string[] };
    expect(data.question).toBe(check.postQuestion);
    expect(data.posts).toHaveLength(60);
    expect(data.posts.every((p) => p.length <= 100)).toBe(true);
    expect(run.stats.cost.chatCostUsd).toBeCloseTo(0.0007);
    expect(check.costUsd).toBeCloseTo(run.stats.cost.totalUsd);
  });

  it('finds the rare posts, asks them apart and raises only the lower end with them', async () => {
    const without = (await checked(selectionId, { ...SMALL, postQuestion: 'Would this post help to answer it at all?', words: [] })).check;
    asks = [];
    const { check } = await checked(selectionId, { ...SMALL, postQuestion: 'Would this post help to answer it at all?', words: ['kestrel'] });
    // Only the matches that the sample doesn't hold.
    expect(sent().length).toBeGreaterThan(0);
    expect(sent().every((t) => t.includes('Kestrel'))).toBe(true);
    expect(check.search).toMatchObject({ found: 6, note: null });
    expect(word(check, 'kestrel')).toMatchObject({ suggested: false, selected: 0, leftOut: 6, dropped: 0, tooCommon: false });
    const [a, b] = [without.measurement.leftOut, check.measurement.leftOut];
    expect(b).toMatchObject({ asked: a.asked, answered: a.answered, matching: a.matching, point: a.point, high: a.high, known: 6 });
    // Not up to six: a model's yes about a single post may be wrong.
    expect(b.low).toBeGreaterThan(a.low);
    expect(b.low).toBeLessThanOrEqual(6);
    expect(check.measurement.selected).toEqual(without.measurement.selected);
  });

  it('shows the best left-out posts with their words marked', async () => {
    // Every post holds “Statement”: too common to search, so it isn't marked either.
    suggesting('kestrel', 'Statement');
    const { check } = await checked(selectionId, { ...SMALL, postQuestion: 'Would this post help to answer the examples?' });
    expect(check.examples).toHaveLength(6);
    expect(check.examples[0]).toMatchObject({ channel: 'Alpha', probability: 0.9, date: expect.any(Number), url: expect.stringContaining('t.me') });
    expect(check.examples[0]!.parts.filter((p) => p.mark).map((p) => p.text)).toEqual(['Kestrel']);
  });

  it('asks a post that is in the sample and among the matches once, and counts it in both', async () => {
    const { check } = await checked(selectionId, { selected: 20, leftOut: 300, postQuestion: 'Would this post help to answer all of it?' });
    expect(sent().filter((t) => t.includes('Kestrel'))).toHaveLength(6);
    // The sample holds every left-out post here (the walk takes a few for near-duplicates).
    expect(check.asked).toBe(check.measurement.selected.posts + check.measurement.leftOut.posts);
    expect(check.measurement.leftOut).toMatchObject({ matching: 6, known: 6, point: 6 });
    expect(check.search!.found).toBe(6);
    const page = (await call<ScopePostPage>('GET', `/api/scope-checks/${check.id}/posts?group=left_out&match=yes`)).body;
    expect(page.total).toBe(6);
  });
});

describe('what the second model read because the search found it', () => {
  it('counts in a larger sample only when the draw chooses it, and is not paid twice', async () => {
    // Jev is unsure of the rare posts, so the second model reads those that the search found.
    const selectionId = await walked([...many(20, { kept: true }), ...many(6, { match: true, says: '[unsure] A Kestrel above the pier.' }), ...many(294)]);
    const small = (await checked(selectionId, SMALL)).check;
    expect(small.reading!.read).toBe(small.reading!.planned);
    let free = () => {};
    holds = new Promise<void>((resolve) => (free = resolve));
    const larger = await start(selectionId, { selected: 20, leftOut: 300 });
    const { checkPosts } = await import('../../src/server/db/scopeChecks.js');
    const sample = (id: string) => checkPosts(id).filter((r) => r.place !== null);
    const found = new Set(checkPosts(small.id).filter((r) => r.place === null && r.reader !== null).map((r) => r.postId));
    expect(found.size).toBeGreaterThan(0);
    // Before anything is drawn for the reading, only what an earlier draw chose counts as read.
    expect(sample(larger.body.checkId).filter((r) => found.has(r.postId)).map((r) => r.reader)).toEqual([...found].map(() => null));
    expect(sample(larger.body.checkId).some((r) => r.reader !== null)).toBe(true);
    free();
    await waitForRun(db, larger.body.runId);
    const { measurement, reading } = await view(larger.body.checkId);
    expect(measurement.leftOut).toMatchObject({ matching: 6, point: 6 });
    expect(reading!.read).toBe(reading!.planned);
    const texts = reader.asks.flat().map((p) => p.text);
    expect(new Set(texts).size).toBe(texts.length);
  });
});

describe('words', () => {
  let selectionId: string;
  beforeAll(async () => {
    selectionId = await walked([
      ...many(3, { kept: true, says: 'کشتی‌ها در بندر' }),
      ...many(2, { says: 'وصلت كشتي إلى الميناء' }),
      ...many(4, { says: 'Причал и пришвартованные катера, всё ещё' }),
      ...many(1, { says: 'Fee of 100% and net_fee on the "quay" (mole) fish* e-boat' }),
      ...many(1, { says: 'Fee of 1000 and netXfee, fishing eXboat' }),
      ...many(50),
    ]);
  });

  it('are found in every script with its variants, as parts of words, with every character as it is', async () => {
    const words = ['کشتی', 'ميناء', 'швартов', 'еще', '100%', 'net_fee', '"quay"', '(mole)', 'fish*', 'e-boat'];
    const { check } = await checked(selectionId, { words });
    expect(check.search!.words.map((w) => [w.word, w.selected, w.leftOut])).toEqual([
      ['کشتی', 3, 2],
      ['ميناء', 0, 2],
      ['швартов', 0, 4],
      ['еще', 0, 4],
      ['100%', 0, 1],
      ['net_fee', 0, 1],
      ['"quay"', 0, 1],
      ['(mole)', 0, 1],
      ['fish*', 0, 1],
      ['e-boat', 0, 1],
    ]);
    expect(check.search!.found).toBe(7);
    expect(suggestions).toEqual([]);
  });

  it('that are in a large share of the posts are not asked about until the user brings them back', async () => {
    suggesting('Statement', 'kestrel', 'швартов');
    const first = (await checked(selectionId, { postQuestion: 'Would this post help to answer the common one?', selected: 3, leftOut: 1 })).check;
    expect(word(first, 'Statement')).toMatchObject({ suggested: true, tooCommon: true });
    expect(first.search!.found).toBe(4);
    asks = [];
    const back = (await checked(selectionId, { postQuestion: 'Would this post help to answer the common one?', words: ['Statement'], commonToo: ['statement'] })).check;
    expect(word(back, 'Statement')).toMatchObject({ suggested: true, tooCommon: false });
    expect(back.search!.found).toBe(word(back, 'Statement').leftOut);
    expect(back.search!.found).toBeGreaterThan(50);
    expect(sent().length).toBeGreaterThan(50);
  });
});

describe('a check without a search', () => {
  let selectionId: string;
  beforeAll(async () => {
    selectionId = await walked(rare());
  });
  let n = 0;
  const own = () => ({ ...SMALL, postQuestion: `Would this post help to answer number ${++n}?` });

  it.each([
    ['the request for words fails', () => (suggest = () => { throw new Error('no such model'); }), 'The model gave no search words (no such model)'],
    ['the answer can’t be used', () => (suggest = () => 'Sure! Here are some words.'), 'no usable search words'],
    ['no word is left of the answer', () => suggesting('a', ' ', 'of'), 'no usable search words'],
    ['no word matches', () => suggesting('zeppelin'), 'None of the search words'],
  ] as const)('goes on and says so when %s', async (_, set, words) => {
    set();
    const { check } = await checked(selectionId, own());
    expect(check.status).toBe('done');
    expect(check.measurement.state).toBe('measured');
    expect(check.search!.note).toContain(words);
    expect(check.search!.found).toBe(0);
    expect(sent()).toHaveLength(50);
  });
});

describe('what a suggestion without words may have cost', () => {
  let selectionId: string;
  beforeAll(async () => {
    selectionId = await walked(rare());
  });
  const usage = { inputTokens: 900, outputTokens: 2000, costUsd: 0.0021 };
  const empty = () => withPaidUsage(new LlmError('The model returned an empty response.', undefined, { maxTokens: 2000 }, undefined, true), usage);

  it.each([
    ['all of it went into thinking', empty, 1, 0.0021],
    ['the time limit was over', () => new LlmError('OpenRouter gave no answer', undefined, undefined, 'timed_out'), 1, 0],
    ['no connection could be opened', () => new LlmError('OpenRouter couldn’t be reached', undefined, undefined, 'not_connected'), 2, 0],
    ['the credit is used up', () => new LlmError('no credit', 402), 2, 0],
  ] as const)('when %s, a later check of the pair asks again only if nothing was paid', async (why, error, times, costUsd) => {
    suggest = () => {
      throw error();
    };
    const pair = { ...SMALL, postQuestion: `Would this post help to answer it when ${why}?` };
    const { check, run } = await checked(selectionId, pair);
    expect(check.measurement.state).toBe('measured');
    expect(check.search!.note).toContain('You can write your own.');
    expect(run.stats.cost.chatCostUsd).toBeCloseTo(costUsd);
    await checked(selectionId, { ...pair, leftOut: 40 });
    expect(suggestions).toHaveLength(times);
  });
});

describe('changing only the words of a small sample', () => {
  let selectionId: string;
  beforeAll(async () => {
    selectionId = await walked([...rare(), ...many(3, { match: true, says: 'An osprey too.' })]);
  });
  const isNew = (text: string) => /Kestrel|osprey/.test(text);
  let n = 0;
  const pair = () => ({ postQuestion: `Would this post help to answer the small sample ${++n}?` });

  it('asks for no larger sample where the model had given no words', async () => {
    suggest = () => {
      throw new LlmError('no credit', 402);
    };
    const p = pair();
    const first = (await checked(selectionId, { ...SMALL, ...p })).check;
    asks = [];
    const { check } = await checked(selectionId, { ...p, words: ['kestrel'] });
    expect(sent().every(isNew)).toBe(true);
    expect(check.measurement.leftOut).toMatchObject({ asked: first.measurement.leftOut.asked, point: first.measurement.leftOut.point });
  });

  it('asks for no larger sample where a check with these words was cancelled or failed', async () => {
    const p = pair();
    const first = (await checked(selectionId, { ...SMALL, ...p, words: ['kestrel'] })).check;
    breaks = 'osprey';
    const failed = await start(selectionId, { ...p, words: ['osprey'] });
    expect((await waitForRun(db, failed.body.runId)).status).toBe('failed');
    breaks = null;
    asks = [];
    const { check } = await checked(selectionId, { ...p, words: ['osprey'] });
    expect(sent().length).toBeGreaterThan(0);
    expect(sent().every(isNew)).toBe(true);
    expect(check.measurement.leftOut.asked).toBe(first.measurement.leftOut.asked);
    // Without words, the words of a finished check count before those of one that failed.
    breaks = 'Statement';
    const other = await start(selectionId, { ...p, words: ['Statement'], commonToo: ['Statement'] });
    expect((await waitForRun(db, other.body.runId)).status).toBe('failed');
    breaks = null;
    const larger = (await checked(selectionId, { ...p, selected: 20, leftOut: 60 })).check;
    expect(larger.search!.words.map((w) => w.word)).toEqual(['osprey']);
  });

  it('asks no match again that Jev refused, and names no cost for it', async () => {
    refuses = 'osprey';
    // Few posts are left out, so the sample holds the refused ones too.
    const selectionId = await walked([...many(20, { kept: true }), ...many(6), ...many(3, { match: true, says: 'An osprey too.' })]);
    const p = pair();
    const first = (await checked(selectionId, { ...SMALL, ...p, words: ['osprey'] })).check;
    expect(first.search).toMatchObject({ found: 3, answered: 0 });
    expect(first.measurement.leftOut.refused).toBe(3);
    asks = [];
    const other = { ...p, words: ['osprey', 'zeppelin'] };
    const { body } = await call<{ estimate: ScopeEstimate }>('POST', `/api/selections/${selectionId}/scope-checks/estimate`, { ...QUESTION, ...other });
    expect(body.estimate.costUsd).toBe(0);
    const { check } = await checked(selectionId, other);
    expect(sent()).toEqual([]);
    expect(check.measurement).toEqual(first.measurement);
    expect(check.asked).toBe(first.asked);
  });

  it('takes a word that nobody can see for none', async () => {
    const p = pair();
    const first = (await checked(selectionId, { ...SMALL, ...p, words: ['kestrel'] })).check;
    const again = await start(selectionId, { ...p, words: ['kestrel', '\u200b', ' '] });
    expect(again).toMatchObject({ status: 200, body: { checkId: first.id } });
  });
});

describe('changing only the words', () => {
  let selectionId: string;
  let first: ScopeCheckView;
  beforeAll(async () => {
    selectionId = await walked([...rare(), ...many(3, { match: true, says: 'An osprey too.' })]);
  });

  it('makes a new check that asks only about matches nobody asked about', async () => {
    suggesting('kestrel');
    first = (await checked(selectionId, SMALL)).check;
    const before = new Set(sent());
    asks = [];
    suggestions = [];
    const next = (await checked(selectionId, { words: ['kestrel', 'osprey'] })).check;
    expect(next.id).not.toBe(first.id);
    expect(suggestions).toEqual([]);
    expect(sent().every((t) => t.includes('osprey') && !before.has(t))).toBe(true);
    expect(sent().length).toBeGreaterThan(0);
    expect(next).toMatchObject({ seed: first.seed, postQuestion: first.postQuestion });
    expect(next.search!.words.map((w) => [w.word, w.suggested])).toEqual([['kestrel', true], ['osprey', false]]);
    expect(next.measurement.leftOut).toMatchObject({ asked: first.measurement.leftOut.asked, point: first.measurement.leftOut.point, high: first.measurement.leftOut.high, known: 9 });
    // The finished one didn't change.
    // The price of a larger sample is no part of it: what was answered since costs nothing any more.
    const price = { larger: first.larger && { ...first.larger, costUsd: expect.any(Number) } };
    expect(await view(first.id)).toEqual({ ...first, ...price });
  });

  it('asks nothing for the same words, and a start without words keeps them', async () => {
    for (const body of [{ words: ['Osprey', 'kestrel '] }, {}]) {
      const again = await start(selectionId, body);
      expect(again.status).toBe(200);
      expect((await view(again.body.checkId)).search!.words.map((w) => w.word)).toEqual(['kestrel', 'osprey']);
    }
    asks = [];
    const larger = (await checked(selectionId, { selected: 20, leftOut: 100 })).check;
    expect(larger.search!.words.map((w) => w.word)).toEqual(['kestrel', 'osprey']);
    expect(suggestions).toHaveLength(0);
  });

  it('keeps what is known to match when a word is taken away', async () => {
    const { check } = await checked(selectionId, { words: ['osprey'] });
    expect(check.measurement.leftOut.known).toBe(9);
    expect(check.search!.found).toBe(3);
  });

  it('is refused while a check of this question runs', async () => {
    let free = () => {};
    holds = new Promise<void>((resolve) => (free = resolve));
    const running = await start(selectionId, { postQuestion: 'Would this post help to answer the running one?', words: ['kestrel'] });
    expect((await start(selectionId, { postQuestion: 'Would this post help to answer the running one?', words: ['osprey'] })).status).toBe(409);
    free();
    await waitForRun(db, running.body.runId);
  });
});

describe('the limit of a check', () => {
  it('asks at most 100 matches, spread over the words', async () => {
    const selectionId = await walked([
      ...many(10, { kept: true }),
      ...many(150, { says: 'A heron stood there.' }),
      ...many(5, { says: 'A kestrel flew.' }),
      ...many(700),
    ]);
    const { check } = await checked(selectionId, { selected: 10, leftOut: 10, words: ['heron', 'kestrel'] });
    const matches = sent().filter((t) => /heron|kestrel/.test(t));
    expect(matches.length).toBeGreaterThanOrEqual(100);
    expect(matches.length).toBeLessThanOrEqual(110);
    expect(matches.filter((t) => t.includes('kestrel'))).toHaveLength(word(check, 'kestrel').leftOut);
    expect(check.search!.found).toBe(word(check, 'heron').leftOut + word(check, 'kestrel').leftOut);
    expect(check.search!.found).toBeGreaterThan(130);
  }, 120_000);

  it('counts the suggestion in what was really charged', async () => {
    const selectionId = await walked([...many(10, { kept: true }), ...many(700)]);
    // Five requests would fit under the limit alone, but not beside the suggestion.
    jevCharge = 0.00595;
    const { run, check } = await checked(selectionId);
    expect(run.stats.cost.totalUsd).toBeLessThanOrEqual(CHECK_LIMIT_USD);
    expect(run.stats.cost.jevCalls).toBe(4);
    expect(check.answered).toBeLessThan(check.asked);
  });

  it('lets the matches give way before the sample is smaller', async () => {
    const selectionId = await walked([...many(10, { kept: true }), ...many(40, { says: 'A kestrel flew.' }), ...many(600)]);
    jevPrice = 1;
    const { check } = await checked(selectionId, { postQuestion: 'Would this post help to answer the dear one?', seed: 7 });
    expect(check.smaller).toBe(true);
    expect(check.search!.found).toBe(40);
    expect(sent()).toHaveLength(check.measurement.selected.asked + check.measurement.leftOut.asked);
  });

  it('asks for no words where the reader model is too dear for the limit', async () => {
    const selectionId = await walked(rare());
    chatPrice = 50;
    const { check } = await checked(selectionId, SMALL);
    expect(suggestions).toEqual([]);
    expect(check.search!.note).toContain('too dear');
    expect(check.measurement.state).toBe('measured');
  });

  it('names a cost before the start that holds the suggestion and the matches', async () => {
    const selectionId = await walked(rare());
    const estimate = async (body: object) => (await call<{ estimate: ScopeEstimate }>('POST', `/api/selections/${selectionId}/scope-checks/estimate`, { ...QUESTION, ...SMALL, ...body })).body.estimate.costUsd!;
    expect(await estimate({})).toBeGreaterThan(await estimate({ words: [] }));
    expect(await estimate({ words: ['kestrel'] })).toBeGreaterThan(await estimate({ words: [] }));
    expect(suggestions).toEqual([]);
  });

  it('has asked the whole sample when it stops, and some matches are left', async () => {
    // A project’s sample of 100 leaves matches outside it, and its four requests fit in the limit.
    const selectionId = await walked([...many(10, { kept: true }), ...many(100, { says: 'A heron stood there.' }), ...many(100)], { leftOut: 100 });
    // Dearer than its price said.
    jevCharge = 0.007;
    const { check } = await checked(selectionId, { words: ['heron'], commonToo: ['heron'], seed: 7 });
    const { selected, leftOut } = check.measurement;
    expect(check.asked).toBeGreaterThan(selected.asked + leftOut.asked);
    expect([selected.answered, leftOut.answered]).toEqual([selected.asked, leftOut.asked]);
    expect(check.answered).toBeLessThan(check.asked);
  });

  it('names a number of posts read and a cost that follow the price of the second model', async () => {
    const selectionId = await walked(rare());
    const estimate = async (price: number) => {
      chatPrice = price;
      return (await call<{ estimate: ScopeEstimate }>('POST', `/api/selections/${selectionId}/scope-checks/estimate`, { ...QUESTION, words: [] })).body.estimate;
    };
    const cheap = await estimate(0.01);
    expect(cheap.readsUpTo).toBeGreaterThan(30);
    // Dearer: the same posts cost more, and past the limit fewer of them are read.
    expect((await estimate(0.02)).costUsd).toBeGreaterThan(cheap.costUsd!);
    const dear = await estimate(0.5);
    expect(dear.readsUpTo).toBeLessThan(cheap.readsUpTo);
    expect(dear.readsUpTo).toBeGreaterThan(0);
    // Without a price: a few posts, and no cost is named.
    expect(await estimate(0)).toMatchObject({ readsUpTo: 30, costUsd: null });
  });
});

// Last in the file: each walk changes the invented posts of the ones after it.
describe('what a search and its sample leave behind', () => {
  it('does not speak of the project’s own words where it has none and the request for words fails', async () => {
    suggest = () => {
      throw new Error('no such model');
    };
    const { check } = await checked(await walked(rare()), { ...SMALL });
    expect(check.search!.note).toContain('the check went without the search');
    expect(check.search!.note).not.toContain('own words');
  });

  it('asks no post of the sample again that got no answer, when only the words change', async () => {
    const selectionId = await walked([...rare(), ...many(3, { match: true, says: 'An osprey too.' })]);
    const pair = { postQuestion: 'Would this post help to answer it, once more?' };
    const first = (await checked(selectionId, { ...SMALL, ...pair, words: ['kestrel'] })).check;
    // Five posts of the sample got no answer, as where their request failed for good.
    const d = (await import('../../src/server/sqlite.js')).getDb();
    const lost = d.prepare('SELECT post_id AS id FROM scope_check_posts WHERE check_id = ? AND place IS NOT NULL ORDER BY post_id LIMIT 5').all(first.id) as { id: number }[];
    for (const { id } of lost) d.prepare("UPDATE scope_check_posts SET probability = NULL, failure = 'jev_error' WHERE check_id = ? AND post_id = ?").run(first.id, id);
    asks = [];
    await checked(selectionId, { ...pair, words: ['osprey'] });
    expect(sent().length).toBeGreaterThan(0);
    expect(sent().every((t) => /Kestrel|osprey/.test(t))).toBe(true);
  });

  it('names fewer posts read where the sample takes more of the limit', async () => {
    const selectionId = await walked(rare());
    const readsUpTo = async (price: number) => {
      jevPrice = price;
      return (await call<{ estimate: ScopeEstimate }>('POST', `/api/selections/${selectionId}/scope-checks/estimate`, { ...QUESTION, words: [] })).body.estimate.readsUpTo;
    };
    chatPrice = 0.5;
    expect(await readsUpTo(1)).toBeLessThan(await readsUpTo(0.02));
  });

  it('names a cost for the larger sample that holds asking for words again, where that failed', async () => {
    const selectionId = await walked([...many(60, { kept: true, match: true }), ...many(200)]);
    suggest = () => {
      throw new Error('no such model');
    };
    const { check } = await checked(selectionId, { selected: 60, leftOut: 10 });
    const { selected, leftOut, costUsd } = check.larger!;
    const estimate = async (body: object) =>
      (await call<{ estimate: ScopeEstimate }>('POST', `/api/selections/${selectionId}/scope-checks/estimate`, { ...QUESTION, selected, leftOut, ...body })).body.estimate.costUsd!;
    expect(costUsd).toBeCloseTo(await estimate({}), 10);
    expect(costUsd).toBeGreaterThan(await estimate({ words: [] }));
  });

  it('offers no larger sample where every post was asked, also when more of them could be read now', async () => {
    const selectionId = await walked([...many(60, { kept: true, match: true }), ...many(2, { match: true, says: '[unsure]' }), ...many(70, { says: '[unsure]' }), ...many(30)]);
    // Too dear to read them all, so that the result stays open for most draws: the first of those is taken.
    chatPrice = 0.4;
    const drawn = async (seed: number): Promise<string> => {
      const { checkId, check } = await checked(selectionId, { selected: 2000, leftOut: 2000, words: [], seed, postQuestion: `Is it about this, ${seed}?` });
      return check.measurement.results.length > 1 ? checkId : drawn(seed + 1);
    };
    const checkId = await drawn(1);
    expect((await view(checkId)).reading).toMatchObject({ limited: true });
    chatPrice = 0.01;
    expect(await view(checkId)).toMatchObject({ larger: null });
  });
});
