// The check of a question (#148): every start uses that of its pair or starts one beside itself, the
// link stands beside the snapshot, and the analysis never waits for it.

import { scopeApp, type ScopeApp } from './fixtures/scopeApp.js';
import { unzip } from './helpers/unzip.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

let t: ScopeApp;
beforeAll(async () => {
  t = await scopeApp();
});
beforeEach(() => t.gate.reset());

const ask = (selectionId: string, body: object) =>
  t.call<{ analysisId: string; runId: string }>('POST', `/api/selections/${selectionId}/analyses`, body);
const linked = async (analysisId: string) => (await t.call('GET', `/api/analyses/${analysisId}/scope-check`)).body;
const checks = () => t.db.listRuns().filter((r) => r.kind === 'scope_check');

describe('a question that starts', () => {
  it('starts a check beside itself and never waits for it', async () => {
    const { selectionId } = await t.walked();
    const release = t.gate.hold();
    const res = await ask(selectionId, { question: 'Who speaks of the wall?' });
    expect(res.status).toBe(202);
    await new Promise((r) => setTimeout(r, 100));
    expect((await linked(res.body.analysisId)).check).toMatchObject({ status: 'running' });
    release();
    await t.settled();
    const after = await linked(res.body.analysisId);
    expect(after).toMatchObject({ why: null, check: { status: 'done' } });
    expect(after.check.measurement.results).toEqual(['fits']);
  });

  it('uses the check of its pair that is there', async () => {
    const { selectionId } = await t.walked();
    const first = await t.call('POST', `/api/selections/${selectionId}/scope-checks/auto`, { question: 'Who speaks of the pier?', columns: [] });
    await t.settled();
    const before = checks().length;
    const res = await ask(selectionId, { question: 'Who speaks of the pier?' });
    await t.settled();
    expect((await linked(res.body.analysisId)).check.id).toBe(first.body.checkId);
    expect(checks()).toHaveLength(before);
  });

  it('keeps the check of a running question when the form’s question changes', async () => {
    const { selectionId } = await t.walked();
    const release = t.gate.hold();
    const first = await t.call('POST', `/api/selections/${selectionId}/scope-checks/auto`, { question: 'Who speaks of the tide?', columns: [] });
    await ask(selectionId, { question: 'Who speaks of the tide?' });
    await t.call('POST', `/api/selections/${selectionId}/scope-checks/auto`, { question: 'Who speaks of the rope?', columns: [] });
    release();
    await t.settled();
    expect((await t.call('GET', `/api/scope-checks/${first.body.checkId}`)).body.check.status).toBe('done');
  });

  it.each([
    ['switched off on the form', { question: 'Who?', scopeCheck: false }, /switched off for this question/],
  ])('%s: not a single request, and the reason is kept', async (_, body, why) => {
    const { selectionId } = await t.walked();
    const res = await ask(selectionId, body);
    await t.settled();
    expect(await linked(res.body.analysisId)).toMatchObject({ check: null, why: expect.stringMatching(why) });
    expect(t.gate.asks.filter((a) => a.kind === 'jev')).toEqual([]);
    expect(checks().filter((r) => r.selectionId === selectionId)).toEqual([]);
  });

  it('says why none was made where the app or the project has it off', async () => {
    const { selectionId } = await t.walked({}, { scopeCheck: { automatic: false } });
    const res = await ask(selectionId, { question: 'Who?' });
    await t.settled();
    expect((await linked(res.body.analysisId)).why).toBe('The check is switched off for this project.');
  });

  it('keeps a failed check as a note, and the question is answered', async () => {
    const { selectionId } = await t.walked();
    t.gate.fails = 'storm';
    const res = await ask(selectionId, { question: 'Who speaks of the storm?' });
    await t.settled();
    expect((await linked(res.body.analysisId)).check).toMatchObject({ status: 'failed', error: expect.any(String) });
    const run = t.db.getRun(res.body.runId)!;
    expect(run.status, run.error ?? '').toBe('done');
  });

  it('starts although the check says the selection was made for something else', async () => {
    const { selectionId } = await t.walked({ kept: 30, matching: 2, dropped: 200, missed: 120 });
    await t.call('POST', `/api/selections/${selectionId}/scope-checks/auto`, { question: 'Who speaks of the lamp?', columns: [] });
    await t.settled();
    const res = await ask(selectionId, { question: 'Who speaks of the lamp?' });
    expect(res.status).toBe(202);
    await t.settled();
    expect((await linked(res.body.analysisId)).check.measurement.results).toEqual(['other']);
  });

  it('keeps what the note needs when the check is gone', async () => {
    const { selectionId } = await t.walked();
    const res = await ask(selectionId, { question: 'Who speaks of the crane?' });
    await t.settled();
    const { id } = (await linked(res.body.analysisId)).check;
    (await import('../src/server/sqlite.js')).getDb().prepare('DELETE FROM scope_checks WHERE id = ?').run(id);
    expect((await linked(res.body.analysisId)).check).toMatchObject({ id, status: 'done', measurement: { results: ['fits'] } });
  });

  it('after a server that stopped in the middle says that the check failed', async () => {
    const { selectionId } = await t.walked();
    const release = t.gate.hold();
    const res = await ask(selectionId, { question: 'Who speaks of the net?' });
    await new Promise((r) => setTimeout(r, 100));
    const { failInterruptedRuns } = await import('../src/server/pipeline/runLedger.js');
    failInterruptedRuns();
    expect((await linked(res.body.analysisId)).check).toMatchObject({ status: 'failed', error: expect.stringMatching(/server stopped/) });
    release();
    await new Promise((r) => setTimeout(r, 200));
  });
});

describe('the method note of an export', () => {
  const methodOf = async (analysisId: string) => {
    const res = await t.app.inject({ method: 'GET', url: `/api/analyses/${analysisId}/export` });
    return unzip(res.rawPayload)['method.md']!.replaceAll('\\', '');
  };

  it('says what the check found', async () => {
    const { selectionId } = await t.walked();
    const res = await ask(selectionId, { question: 'Who speaks of the bridge?' });
    await t.settled();
    const note = await methodOf(res.body.analysisId);
    expect(note).toContain('Does the question fit the selection');
    expect(note).toContain('The question fits this selection.');
  });

  it('says that none was made for an analysis of a version without the check', async () => {
    const { selectionId } = await t.walked();
    const res = await ask(selectionId, { question: 'Who speaks of the dredger?' });
    await t.settled();
    (await import('../src/server/sqlite.js')).getDb().prepare('DELETE FROM checks_of_runs').run();
    expect(await methodOf(res.body.analysisId)).toContain('No check was made: this version of the app didn’t have one.');
  });
});

describe('the requests at once of a check', () => {
  const atOnce = async (path: string) => {
    const { selectionId } = await t.walked({ kept: 100, matching: 50, dropped: 200, missed: 3 });
    t.gate.reset();
    await t.call('POST', `/api/selections/${selectionId}/${path}`, { question: 'Who?', columns: [], words: ['harbour'] });
    await t.settled();
    return t.gate.atOnce;
  };

  it('are half of the app’s where nobody asked for it, so that readers aren’t slowed', async () => {
    expect(await atOnce('scope-checks/auto')).toBe(2);
    expect(await atOnce('scope-checks')).toBe(4);
  });
});
