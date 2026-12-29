// The second model refuses or the server stops, while a question's check is read (#68, the last review):
// Jev's result stays, the reason is said, and what was paid for is asked again by nobody.

import { scopeApp, type ScopeApp } from '../fixtures/scopeApp.js';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readingSentence } from '../../src/shared/scopeCheckWords.js';
import { appOf } from '../helpers/appOf.js';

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
const refuseAfterFirst = (status: number) => {
  t.gate.readerSays = (text) => ((t.gate.readerStatus = status), text.includes('[match]'));
};

const REASONS = [
  [401, 'OpenRouter refused the key'],
  [402, 'the OpenRouter account has no credit'],
  [429, 'OpenRouter says there are too many requests'],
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
    if (status !== 429) expect(asked('reader')).toBe(1);
    t.gate.reset();
    const next = await start(selectionId);
    await t.settled();
    expect(next.checkId).not.toBe(first.checkId);
    expect(asked('jev')).toBe(0);
    expect((await view(next.checkId)).reading).toMatchObject({ note: null, limited: false });
    expect((await view(next.checkId)).reading.read).toBeGreaterThan(0);
  });

  it.each(REASONS)('refused with status %i after its first answer: what it read counts, and the rest is said', async (status, why) => {
    const { selectionId } = await t.walked();
    t.gate.reset();
    refuseAfterFirst(status);
    const { checkId } = await start(selectionId);
    await t.settled();
    const { reading, status: ended } = await view(checkId);
    expect(ended).toBe('done');
    expect(reading).toMatchObject({ note: null, limited: false, why });
    expect(reading.read).toBeGreaterThan(0);
    expect(reading.planned).toBeGreaterThan(reading.read);
    expect(readingSentence(reading, 'measured')).toContain(`got no answer (${why})`);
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
