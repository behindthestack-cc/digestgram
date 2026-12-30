import type { ScopeEstimate } from '../../src/shared/scopeCheck.js';
// The second model refuses or the server stops, while a question's check is read (#68, the last review):
// Jev's result stays, the reason is said, and what was paid for is asked again by nobody.

import { NONE_MATCHES, postsSent, scopeApp, SEARCH_WORDS, type ScopeApp } from '../fixtures/scopeApp.js';
import { claudeStandIn } from '../helpers/claudeStandIn.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readingSentence } from '../../src/shared/scopeCheckWords.js';
import { appOf } from '../helpers/appOf.js';
import { CHECK_LIMIT_USD } from '../../src/shared/scopeCheck.js';

let t: ScopeApp;
beforeAll(async () => {
  t = await scopeApp(async () => {
    const { registerScopeChecks } = await import('../../src/server/scopeCheck/routes.js');
    return appOf(registerScopeChecks);
  });
});
beforeEach(() => t.gate.reset());

const question = { question: 'What is said about the harbour wall?', columns: [{ name: 'claim', description: 'what is claimed' }] };
const start = async (selectionId: string, more: object = {}) => (await t.call('POST', `/api/selections/${selectionId}/scope-checks`, { ...question, ...more })).body as { checkId: string; runId: string };
const view = async (id: string) => (await t.call('GET', `/api/scope-checks/${id}`)).body.check;
const asked = (kind: string) => t.gate.asks.filter((a) => a.kind === kind).length;
/** The second model answers its first request, then refuses with this status. */
const refuseAfterFirst = (status: number | 'not_connected') => {
  t.gate.readerSays = (text) => ((t.gate.readerStatus = status), text.includes('[match]'));
};

const REASONS = [
  [401, 'OpenRouter refused the key'],
  [402, 'the OpenRouter account has no credit'],
  [429, 'OpenRouter says there are too many requests'],
  ['not_connected', 'OpenRouter wasn’t reached'],
] as const;

describe('the second model of a question’s check', () => {
  it.each(REASONS)('refused with status %s: Jev’s result stands, and the next check asks Jev nothing', async (status, why) => {
    const { selectionId } = await t.walked();
    t.gate.reset();
    t.gate.readerStatus = status;
    const first = await start(selectionId);
    await t.settled();
    const check = await view(first.checkId);
    expect(check).toMatchObject({ status: 'done', reading: { read: 0, note: 'failed', why }, measurement: { state: 'measured' } });
    expect(readingSentence(check.reading, 'measured')).toContain(`The second model couldn’t be asked (${why})`);
    if (status === 401 || status === 402) expect(asked('reader')).toBe(1);
    t.gate.reset();
    const next = await start(selectionId);
    await t.settled();
    expect(next.checkId).not.toBe(first.checkId);
    expect(asked('jev')).toBe(0);
    expect((await view(next.checkId)).reading).toMatchObject({ note: null, limited: false });
    expect((await view(next.checkId)).reading.read).toBeGreaterThan(0);
  });

  it.each(REASONS)('refused with status %s after its first answer: what it read counts, and the next check reads only the rest', async (status, why) => {
    const { selectionId } = await t.walked();
    t.gate.reset();
    refuseAfterFirst(status);
    const { checkId } = await start(selectionId);
    await t.settled();
    const first = await view(checkId);
    expect(first).toMatchObject({ status: 'done', reading: { note: 'stopped', limited: false, why } });
    expect(first.reading.read).toBeGreaterThan(0);
    expect(first.reading.planned).toBeGreaterThan(first.reading.read);
    expect(readingSentence(first.reading, 'measured')).toContain(`got no answer (${why})`);
    t.gate.reset();
    const next = await start(selectionId);
    await t.settled();
    expect(next.checkId).not.toBe(checkId);
    const after = await view(next.checkId);
    expect(after).toMatchObject({ seed: first.seed, measurement: { selected: { asked: first.measurement.selected.asked } }, reading: { note: null, read: first.reading.planned } });
    expect(asked('jev')).toBe(0);
    expect(asked('reader')).toBe(Math.ceil((first.reading.planned - first.reading.read) / 10));
  });

  it('all attempts together stay within one check’s limit', async () => {
    const { selectionId } = await t.walked();
    t.gate.reset();
    const ids: string[] = [];
    // Twice it answers once and then finds no credit, the third time it reads as far as it may.
    for (const refuse of [true, true, false]) {
      t.gate.reset();
      t.gate.readerPlan = (n) => (refuse ? { usd: 0.004, ...(n > 1 ? { status: 402 } : {}) } : { usd: 0.006 });
      ids.push((await start(selectionId)).checkId);
      await t.settled();
    }
    expect(new Set(ids).size).toBe(3);
    const spent = await Promise.all(ids.map(async (id) => (await view(id)).costUsd as number));
    expect(spent.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(CHECK_LIMIT_USD);
    expect((await view(ids[2]!)).reading).toMatchObject({ note: null, limited: true });
  });

  it('the next attempt keeps the sample of the stopped one, also where the app would now draw a larger one', async () => {
    const { selectionId } = await t.walked();
    t.gate.reset();
    refuseAfterFirst(402);
    await start(selectionId, { selected: 40, leftOut: 20 });
    await t.settled();
    t.gate.reset();
    const next = await start(selectionId);
    await t.settled();
    expect((await view(next.checkId)).measurement).toMatchObject({ selected: { asked: 40 }, leftOut: { asked: 20 } });
    expect(asked('jev')).toBe(0);
  });

  it('an attempt cut off by a stopping server has spent its part of the limit too', async () => {
    const { selectionId } = await t.walked();
    t.gate.reset();
    t.gate.readerPlan = (n) => (n > 1 ? { status: 402 } : { usd: 0.005 });
    const first = await start(selectionId);
    await t.settled();
    t.gate.reset();
    t.gate.readerPlan = (n) => (n > 1 ? { status: 402, waitMs: 300 } : { usd: 0.008 });
    const cut = await start(selectionId);
    await vi.waitFor(() => expect(asked('reader')).toBeGreaterThan(1), { timeout: 10_000 });
    (await import('../../src/server/atStart.js')).failInterruptedRuns(); // what the next start does
    await new Promise((r) => setTimeout(r, 500));
    t.gate.reset();
    t.gate.readerPlan = () => ({ usd: 0.006 });
    const last = await start(selectionId);
    await t.settled();
    const spent = await Promise.all([first, cut, last].map(async (c) => (await view(c.checkId)).costUsd as number));
    expect(spent.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(CHECK_LIMIT_USD);
  });

  /** A check that found more matches than it may ask about, whose second model stopped with this much left. */
  const stoppedBeforeAllMatches = async (selectionId: string, leftUsd: number) => {
    const words = { words: ['match'], commonToo: ['match'] };
    t.gate.reset();
    // The second request is dear, while those beside it are refused.
    t.gate.readerPlan = (n) => (n === 1 ? {} : n === 2 ? { usd: CHECK_LIMIT_USD - leftUsd - (asked('jev') + 1) * 0.0001, waitMs: 100 } : { status: 402 });
    const first = await start(selectionId, { ...words, selected: 40, leftOut: 20 });
    await t.settled();
    expect((await view(first.checkId)).reading.leftUsd).toBeCloseTo(leftUsd, 10);
    t.gate.reset();
    return { first, again: () => start(selectionId, words) };
  };

  it('the next attempt asks Jev about further matches only within what is left', async () => {
    const { selectionId } = await t.walked({ dropped: 300, missed: 160 });
    const { first, again } = await stoppedBeforeAllMatches(selectionId, 0.000001);
    const next = await again();
    await t.settled();
    expect(next.checkId).not.toBe(first.checkId);
    expect(t.gate.asks).toEqual([]);
  });

  it('an attempt cancelled while Jev was asked has spent its part of the limit too', async () => {
    const { selectionId } = await t.walked({ dropped: 300, missed: 160 });
    const { first, again } = await stoppedBeforeAllMatches(selectionId, 0.02);
    const release = t.gate.hold();
    const cut = await again();
    await vi.waitFor(() => expect(asked('jev')).toBeGreaterThan(0), { timeout: 10_000 });
    (await import('../../src/server/runs.js')).cancelRun(cut.runId);
    release();
    await t.settled();
    expect(await view(cut.checkId)).toMatchObject({ status: 'cancelled' });
    const last = await again();
    await t.settled();
    const spent = await Promise.all([first, cut, last].map(async (c) => (await view(c.checkId)).costUsd as number));
    expect(spent[1]).toBeGreaterThan(0);
    expect((await view(last.checkId)).reading.leftUsd).toBeCloseTo(CHECK_LIMIT_USD - spent.reduce((a, b) => a + b, 0), 10);
  });

  it('with nothing left the same start makes no request, and a larger sample can still be started', async () => {
    const { selectionId } = await t.walked();
    t.gate.reset();
    // The second request costs more than the whole limit while those beside it are refused.
    t.gate.readerPlan = (n) => (n === 1 ? {} : n === 2 ? { usd: 2 * CHECK_LIMIT_USD, waitMs: 100 } : { status: 402 });
    const first = await start(selectionId, { selected: 40, leftOut: 20 });
    await t.settled();
    expect((await view(first.checkId)).reading).toMatchObject({ note: 'stopped', leftUsd: 0 });
    t.gate.reset();
    expect((await start(selectionId)).checkId).toBe(first.checkId);
    expect(t.gate.asks).toEqual([]);
    const larger = await start(selectionId, { selected: 70, leftOut: 40 });
    await t.settled();
    expect(larger.checkId).not.toBe(first.checkId);
    expect(asked('reader')).toBeGreaterThan(0);
  });

  it('and a server that stopped: the next check goes on with every stored answer', async () => {
    const { selectionId } = await t.walked();
    t.gate.reset();
    // Held from the second request of the second model on.
    let release = () => {};
    t.gate.readerSays = (text) => {
      if (asked('reader') === 1) release = t.gate.hold();
      return text.includes('[match]');
    };
    const first = await start(selectionId);
    await vi.waitFor(() => expect(asked('reader')).toBeGreaterThan(1), { timeout: 10_000 });
    (await import('../../src/server/atStart.js')).failInterruptedRuns(); // what the next start does
    const { getDb } = await import('../../src/server/sqlite.js');
    const answers = (id: string) =>
      new Map((getDb().prepare('SELECT post_id, reader FROM scope_check_posts WHERE check_id = ? AND reader IS NOT NULL').all(id) as { post_id: number; reader: number }[]).map((r) => [r.post_id, r.reader]));
    const stopped = answers(first.checkId);
    expect(stopped.size).toBeGreaterThan(0);
    expect(await view(first.checkId)).toMatchObject({ status: 'failed', error: 'The server stopped during this run.' });
    const jev = asked('jev');
    const sent = asked('reader');
    t.gate.readerSays = null;
    release();
    const next = await start(selectionId);
    await t.settled();
    expect(next.checkId).not.toBe(first.checkId);
    const after = await view(next.checkId);
    expect(after).toMatchObject({ status: 'done', seed: (await view(first.checkId)).seed });
    expect(asked('jev')).toBe(jev);
    // It reads what is left: as many requests as the plan has without those it has read already.
    const kept = answers(next.checkId);
    for (const [post, said] of stopped) expect(kept.get(post)).toBe(said);
    expect(asked('reader') - sent).toBe(Math.ceil((after.reading.planned - stopped.size) / 10));
  });
});

describe('a question’s check while the switch of the chat models is flipped', () => {
  let claude: ReturnType<typeof claudeStandIn>;
  let flip: (toClaude: boolean) => void;
  let isOnClaude: () => boolean;
  let llm: typeof import('../../src/server/llm.js');
  beforeAll(async () => {
    claude = claudeStandIn();
    flip = (await import('../../src/server/appSettings.js')).switchChatModels;
    isOnClaude = (await import('../../src/server/appSettings.js')).claudeSwitchedOn;
    llm = await import('../../src/server/llm.js');
  });
  afterAll(() => {
    flip(false);
    claude.remove();
  });

  it.each([
    ['OpenRouter', false],
    ['the Claude subscription', true],
  ] as const)('asks %s, where it began, for the search words and as the second model', async (_name, onClaude) => {
    flip(false);
    const { selectionId } = await t.walked();
    t.gate.reset();
    // Unsure about every post, so that the second model reads.
    t.gate.jevSays = 0.5;
    claude.play({ answers: [SEARCH_WORDS, NONE_MATCHES] });
    flip(onClaude);
    // The prices are looked up first, and the models are chosen after them.
    const list = vi.mocked(llm.listModels).getMockImplementation()!;
    vi.mocked(llm.listModels).mockImplementationOnce(async () => (flip(!onClaude), list()));
    await start(selectionId);
    await t.settled();
    expect(isOnClaude()).toBe(!onClaude);
    expect([asked('chat') > 0, asked('reader') > 0]).toEqual([!onClaude, !onClaude]);
    const models = claude.asked().map((c) => c.args[c.args.indexOf('--model') + 1]);
    expect([...new Set(models)]).toEqual(onClaude ? ['claude-haiku-5-5', 'claude-sonnet-5-5'] : []);
  });
});

describe('the second model of a question’s check on the Claude subscription', () => {
  let claude: ReturnType<typeof claudeStandIn>;
  let flip: (toClaude: boolean) => void;
  beforeAll(async () => {
    claude = claudeStandIn();
    flip = (await import('../../src/server/appSettings.js')).switchChatModels;
    flip(true);
  });
  afterAll(() => {
    flip(false);
    claude.remove();
  });

  /** More posts than a check reads, so that only the limit ends it. */
  const many = () => t.walked({ kept: 300, matching: 150, dropped: 200, missed: 60 }, { postsPerChannel: 600, scopeCheck: { selected: 100, leftOut: 50 } });

  it('reads at most 60 posts, and 300 where the user starts a larger sample, and costs only Jev’s dollars', async () => {
    const { selectionId } = await many();
    t.gate.reset();
    // Unsure about every post, so the second model would read them all.
    t.gate.jevSays = 0.5;
    claude.play({ answers: [SEARCH_WORDS, NONE_MATCHES] });
    const first = await start(selectionId);
    await t.settled();
    expect(postsSent(claude)).toBe(60);
    const check = await view(first.checkId);
    expect(check).toMatchObject({ reading: { read: 60, note: null, limited: true } });
    // Nothing for the search words and the 6 requests of the second model.
    expect(claude.asked()).toHaveLength(7);
    expect(check.costUsd).toBeCloseTo(asked('jev') * 0.0001, 10);

    claude.play({ answers: [NONE_MATCHES] });
    await start(selectionId, { selected: 300, leftOut: 200 });
    await t.settled();
    expect(postsSent(claude)).toBe(300);
  });

  it('says before the start the tokens of at most 60 posts, and of at most 300 for a larger sample', async () => {
    const { selectionId } = await many();
    t.gate.reset();
    t.gate.jevSays = 0.5;
    const estimate = (await t.call('POST', `/api/selections/${selectionId}/scope-checks/estimate`, question)).body.estimate as ScopeEstimate;
    expect(estimate.readsUpTo).toBe(60);
    // At least what the second model writes about 60 posts.
    expect(estimate.tokens!).toBeGreaterThan(60 * 150);
    // With words of the user's own no model is asked for any.
    const own = (await t.call('POST', `/api/selections/${selectionId}/scope-checks/estimate`, { ...question, words: ['harbour'] })).body.estimate as ScopeEstimate;
    expect(own.readsUpTo).toBe(60);
    expect(estimate.tokens! - own.tokens!).toBeGreaterThan(600);
    claude.play({ answers: [SEARCH_WORDS, NONE_MATCHES] });
    const first = await start(selectionId);
    await t.settled();
    const { larger } = await view(first.checkId);
    claude.play({ answers: [NONE_MATCHES] });
    await start(selectionId, { selected: larger.selected, leftOut: larger.leftOut });
    await t.settled();
    expect(postsSent(claude)).toBeGreaterThan(60);
    expect(larger.readsUpTo).toBeGreaterThanOrEqual(postsSent(claude));
    expect(larger.readsUpTo).toBeLessThanOrEqual(300);
    // At least what it writes about them, and Claude Code's own 600 tokens for each ten.
    expect(larger.tokens).toBeGreaterThan(larger.readsUpTo! * (150 + 60));
  });

  /** What the form says is read at most, and how many posts a check of the same with each of these seeds then reads. */
  const saidAndRead = async (selectionId: string, body: object, seeds: number[]) => {
    const { getDb } = await import('../../src/server/sqlite.js');
    const said = ((await t.call('POST', `/api/selections/${selectionId}/scope-checks/estimate`, { ...question, ...body })).body.estimate as ScopeEstimate).readsUpTo;
    const read: number[] = [];
    for (const seed of seeds) {
      claude.play({ answers: [NONE_MATCHES] });
      await start(selectionId, { ...body, seed });
      await t.settled();
      read.push(postsSent(claude));
      // The next draw is again that of a first check, as the estimate's was.
      getDb().prepare('DELETE FROM scope_checks').run();
    }
    return { said, read };
  };

  it('reads no more posts than it said before the start, whichever are drawn', async () => {
    const { selectionId } = await t.walked({ kept: 60, matching: 10, dropped: 60, missed: 32 }, { postsPerChannel: 600 });
    t.gate.reset();
    t.gate.jevSays = 0.5;
    const { said, read } = await saidAndRead(selectionId, { selected: 10, leftOut: 10, words: ['match'], commonToo: ['match'] }, [1, 2, 3, 4, 5, 6, 7, 8]);
    // The matches of the search are read beside the 20 of the sample, and the draws hold unlike many of them.
    expect(new Set(read).size).toBeGreaterThan(1);
    expect(Math.min(...read)).toBeGreaterThan(20);
    expect(said).toBeGreaterThanOrEqual(Math.max(...read));
    expect(said).toBe(10 + 10 + 32);
  });

  it('says so many too where Jev’s price cuts the sample, which holds unlike many posts of each draw then', async () => {
    const { selectionId } = await many();
    const { getDb } = await import('../../src/server/sqlite.js');
    getDb().prepare('UPDATE collection_posts SET text = text || text || text WHERE id % 2 = 0').run();
    const llm = await import('../../src/server/llm.js');
    const list = vi.mocked(llm.listModels).getMockImplementation()!;
    const { chat, decisions } = await list();
    vi.mocked(llm.listModels).mockResolvedValue({ chat, decisions: decisions.map((m) => ({ ...m, promptPrice: 12 })) });
    const estimate = async (seed?: number) =>
      (await t.call('POST', `/api/selections/${selectionId}/scope-checks/estimate`, { ...question, words: ['match'], ...(seed ? { seed } : {}) })).body.estimate as ScopeEstimate;
    const said = await estimate();
    const samples: number[] = [];
    for (let seed = 1; seed <= 30; seed++) samples.push((await estimate(seed)).posts);
    vi.mocked(llm.listModels).mockImplementation(list);
    expect(said.smaller).toBe(true);
    expect(new Set(samples).size).toBeGreaterThan(1);
    expect(Math.max(...samples)).toBeLessThan(60);
    expect(said.readsUpTo).toBeGreaterThanOrEqual(Math.max(...samples));
  });

  it('asks no further request once the usage stop is passed, and only Jev where it holds from the start', async () => {
    (await import('../../src/server/models/usageStop.js')).clearUsage();
    const { selectionId } = await many();
    t.gate.reset();
    t.gate.jevSays = 0.5;
    claude.play({ answers: [SEARCH_WORDS, { ...NONE_MATCHES, weekUsed: 0.9 }] });
    const first = await start(selectionId);
    await t.settled();
    expect(claude.asked()).toHaveLength(2);
    expect((await view(first.checkId)).reading).toMatchObject({ read: 10, note: 'stopped', why: expect.stringContaining('usage stop') });

    const { selectionId: other } = await many();
    t.gate.reset();
    claude.play({});
    const second = await start(other);
    await t.settled();
    expect(asked('jev')).toBeGreaterThan(0);
    expect(claude.calls()).toEqual([]);
    expect((await view(second.checkId)).reading).toMatchObject({ read: 0, note: 'failed', why: expect.stringContaining('usage stop') });
    (await import('../../src/server/models/usageStop.js')).clearUsage();
  });

  it('leaves Jev two thirds of the dollar limit, though the second model costs none of it', async () => {
    const { selectionId } = await t.walked({ kept: 300, matching: 150, dropped: 600, missed: 60 }, { postsPerChannel: 900 });
    // Jev so dear that the limit decides how many posts it is asked about.
    const llm = await import('../../src/server/llm.js');
    const list = vi.mocked(llm.listModels).getMockImplementation()!;
    vi.mocked(llm.listModels).mockImplementationOnce(async () => {
      const { chat, decisions } = await list();
      return { chat, decisions: decisions.map((m) => ({ ...m, promptPrice: 1 })) };
    });
    const { estimate } = (await t.call('POST', `/api/selections/${selectionId}/scope-checks/estimate`, question)).body;
    expect(estimate.smaller).toBe(true);
    expect(estimate.costUsd).toBeGreaterThan(CHECK_LIMIT_USD / 2);
    expect(estimate.costUsd).toBeLessThanOrEqual((CHECK_LIMIT_USD * 2) / 3);
  });

  it('keeps all attempts at a check that stopped to one limit of posts, and says why it stopped', async () => {
    const { selectionId } = await many();
    t.gate.reset();
    claude.play({ answers: [SEARCH_WORDS, NONE_MATCHES, { fixture: 'weekly' }] });
    const first = await start(selectionId);
    await t.settled();
    const stopped = await view(first.checkId);
    expect(stopped).toMatchObject({ status: 'done', reading: { read: 10, note: 'stopped' } });
    expect(stopped.reading.why).toContain('Claude Code says your Claude subscription reached its weekly usage limit');
    expect(t.gate.asks.filter((a) => a.kind === 'jev').length).toBeGreaterThan(0);

    t.gate.reset();
    claude.play({ answers: [NONE_MATCHES] });
    // The limit's time has passed.
    (await import('../../src/server/models/usageStop.js')).clearUsage();
    const next = await start(selectionId);
    await t.settled();
    expect(next.checkId).not.toBe(first.checkId);
    expect(asked('jev')).toBe(0);
    expect(postsSent(claude)).toBe(50);
    expect((await view(next.checkId)).reading).toMatchObject({ read: 60, note: null });
  });
});
