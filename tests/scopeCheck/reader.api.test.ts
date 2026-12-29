// The second model refuses or the server stops, while a question's check is read (#68, the last review):
// Jev's result stays, the reason is said, and what was paid for is asked again by nobody.

import { scopeApp, type ScopeApp } from '../fixtures/scopeApp.js';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
const start = async (selectionId: string) => (await t.call('POST', `/api/selections/${selectionId}/scope-checks`, question)).body as { checkId: string; runId: string };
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
  it.each(REASONS)('refused with status %i: Jev’s result stands, and the next check asks Jev nothing', async (status, why) => {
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

  it('one failed request among answered ones leaves the check as it is', async () => {
    const { selectionId } = await t.walked();
    t.gate.reset();
    t.gate.readerPlan = (n) => (n === 2 ? { status: 500 } : {});
    const { checkId } = await start(selectionId);
    await t.settled();
    expect((await view(checkId)).reading.note).toBeNull();
    expect((await start(selectionId)).checkId).toBe(checkId);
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
    await t.call('POST', `/api/selections/${selectionId}/scope-checks`, { ...question, selected: 40, leftOut: 20 });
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

  it('with nothing left the same start makes no request, and a larger sample can still be started', async () => {
    const { selectionId } = await t.walked();
    t.gate.reset();
    // The second request costs more than the whole limit while those beside it are refused.
    t.gate.readerPlan = (n) => (n === 1 ? {} : n === 2 ? { usd: 2 * CHECK_LIMIT_USD, waitMs: 100 } : { status: 402 });
    const small = { ...question, selected: 40, leftOut: 20 };
    const first = (await t.call('POST', `/api/selections/${selectionId}/scope-checks`, small)).body;
    await t.settled();
    expect((await view(first.checkId)).reading).toMatchObject({ note: 'stopped', leftUsd: 0 });
    t.gate.reset();
    expect((await start(selectionId)).checkId).toBe(first.checkId);
    expect(t.gate.asks).toEqual([]);
    const larger = (await t.call('POST', `/api/selections/${selectionId}/scope-checks`, { ...question, selected: 70, leftOut: 40 })).body;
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
