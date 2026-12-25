// The check of a digest (#148): of the selection's own criteria, from Jev's stored answers, beside
// the digest, which it changes in nothing.

import { scopeApp, type ScopeApp } from './fixtures/scopeApp.js';
import { unzip } from './helpers/unzip.js';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

let t: ScopeApp;
let sent: { model: string; system: string; user: string }[] = [];
beforeAll(async () => {
  t = await scopeApp();
  const llm = await import('../src/server/llm.js');
  const chat = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    // The requests of the check are counted by the gate; these are the digest's own.
    if (!String(opts.system).includes('a first filter was not sure about')) sent.push({ model: opts.model!, system: String(opts.system), user: opts.user });
    return chat(opts);
  });
});
beforeEach(() => {
  t.gate.reset();
  sent = [];
});

const linked = async (digestId: string) => (await t.call('GET', `/api/digests/${digestId}/scope-check`)).body;
const appOn = (automatic: boolean | null) => t.call('POST', '/api/scope-check/settings', { automatic });

/** Writes a digest and waits for it, and for its check. */
async function digest(selectionId: string): Promise<string> {
  const res = await t.call<{ runId: string }>('POST', `/api/selections/${selectionId}/digests`, {});
  expect(res.status, res.body.error).toBe(202);
  await t.settled();
  const run = t.db.getRun(res.body.runId)!;
  expect(run.status, run.error ?? '').toBe('done');
  return run.digestId!;
}

describe('a digest', { timeout: 30_000 }, () => {
  it('gets the check of its selection’s criteria: nothing is asked of Jev, and the stronger model reads', async () => {
    const { selectionId } = await t.walked();
    t.gate.reset();
    const after = await linked(await digest(selectionId));
    expect(after).toMatchObject({ known: true, why: null, check: { status: 'done', about: 'criteria' } });
    expect(after.ownWriter).toBeUndefined();
    expect(t.gate.asks.filter((a) => a.kind === 'jev')).toEqual([]);
    expect(t.gate.asks.filter((a) => a.kind === 'reader').length).toBeGreaterThan(0);
    const m = after.check.measurement;
    expect([m.selected.asked, m.leftOut.asked]).toEqual([m.selected.posts, m.leftOut.posts]);
    expect(after.check.postQuestion).toContain('harbour life');
  });

  it('asks the writer and the readers the same with and without the check', async () => {
    const { selectionId } = await t.walked();
    await appOn(false);
    sent = [];
    await digest(selectionId);
    const without = sent;
    expect(t.gate.asks.filter((a) => a.kind === 'reader')).toEqual([]);
    await appOn(null);
    sent = [];
    await digest(selectionId);
    expect(t.gate.asks.filter((a) => a.kind === 'reader').length).toBeGreaterThan(0);
    expect(without.length).toBeGreaterThan(0);
    expect(sent).toEqual(without);
  });

  it('is written although the check is still running, and takes the check of the digest before it', async () => {
    const { selectionId } = await t.walked();
    const release = t.gate.hold();
    const res = await t.call<{ runId: string }>('POST', `/api/selections/${selectionId}/digests`, {});
    await vi.waitFor(() => expect(t.db.getRun(res.body.runId)!.status).toBe('done'), { timeout: 10_000 });
    const first = t.db.getRun(res.body.runId)!.digestId!;
    // The digest doesn't wait for its check, so it can be there before the check has started.
    await vi.waitFor(async () => expect((await linked(first)).check).toMatchObject({ status: 'running' }));
    release();
    await t.settled();
    const again = await digest(selectionId);
    expect((await linked(again)).check.id).toBe((await linked(first)).check.id);
  });

  it('says why it has none: switched off, or a selection chosen by hand', async () => {
    const { selectionId } = await t.walked({}, { scopeCheck: { automatic: false } });
    t.gate.reset();
    expect(await linked(await digest(selectionId))).toMatchObject({ check: null, why: 'The check is switched off for this project.' });
    expect(t.gate.asks).toEqual([]);
  });

  it('has the check when “Run now” writes it', async () => {
    const { projectId } = await t.walked();
    const { startRun } = await import('../src/server/pipeline/run.js');
    const run = await startRun(projectId, { thenRun: 'digest' });
    await vi.waitFor(() => expect(t.db.getRun(run.runId)!.status).toBe('done'), { timeout: 30_000 });
    await t.settled();
    expect((await linked(t.db.getRun(run.runId)!.digestId!)).check).toMatchObject({ status: 'done', about: 'criteria' });
  });

  it('writes in the method note what was found, and that it isn’t about the writer’s own instructions', async () => {
    const { selectionId } = await t.walked({}, { digestInstructions: 'Write it as a short letter.' });
    const id = await digest(selectionId);
    expect((await linked(id)).ownWriter).toBe(true);
    const res = await t.app.inject({ method: 'GET', url: `/api/digests/${id}/export` });
    const note = unzip(res.rawPayload)['method.md']!.replaceAll('\\', '');
    expect(note).toContain('The filter kept what its criteria ask for.');
    expect(note).toContain('This check is about the selection’s criteria, not about the instructions you gave the writer.');
  });

  it('forgets what it kept of the check when it is deleted', async () => {
    const { selectionId } = await t.walked();
    const id = await digest(selectionId);
    const { getDb } = await import('../src/server/sqlite.js');
    const runId = t.db.listRuns().find((r) => r.digestId === id)!.id;
    const kept = () => getDb().prepare('SELECT count(*) AS n FROM checks_of_runs WHERE run_id = ?').get(runId);
    expect(kept()).toMatchObject({ n: 1 });
    await t.call('DELETE', `/api/digests/${id}`);
    expect(kept()).toMatchObject({ n: 0 });
    expect((await linked(id)).known).toBe(false);
  });

  it.each([401, 402, 429])('stands on Jev’s answers where the second model is refused with status %i, and the next digest has it read again', async (status) => {
    const { selectionId } = await t.walked();
    t.gate.reset();
    t.gate.readerStatus = status;
    const read = async () => {
      const { check } = await linked(await digest(selectionId));
      return (await t.call('GET', `/api/scope-checks/${check.id}`)).body.check;
    };
    const first = await read();
    expect(first).toMatchObject({ status: 'done', reading: { read: 0, note: 'failed' }, measurement: { state: 'measured' } });
    t.gate.readerStatus = null;
    const next = await read();
    expect(next.id).not.toBe(first.id);
    expect(next.reading.read).toBeGreaterThan(0);
  });

  it('says the check failed where the server stopped during the reading, and the next digest has one again', async () => {
    const { selectionId } = await t.walked();
    const release = t.gate.hold();
    const res = await t.call<{ runId: string }>('POST', `/api/selections/${selectionId}/digests`, {});
    await vi.waitFor(() => {
      expect(t.db.getRun(res.body.runId)!.status).toBe('done');
      expect(t.gate.asks.some((a) => a.kind === 'reader')).toBe(true);
    }, { timeout: 10_000 });
    const id = t.db.getRun(res.body.runId)!.digestId!;
    (await import('../src/server/pipeline/runLedger.js')).failInterruptedRuns(); // what the next start does
    const stopped = (await linked(id)).check;
    expect(stopped).toMatchObject({ status: 'failed' });
    release();
    await new Promise((r) => setTimeout(r, 50));
    const next = (await linked(await digest(selectionId))).check;
    expect(next).toMatchObject({ status: 'done' });
    expect(next.id).not.toBe(stopped.id);
  });

  it('is never the check of a question, however close it is', async () => {
    const { selectionId } = await t.walked();
    await digest(selectionId);
    const found = (await t.call('POST', `/api/selections/${selectionId}/scope-checks/find`, { question: 'harbour life', columns: [] })).body;
    expect(found).toEqual({ check: null, matches: false });
  });
});

describe('the way out of a bad check of criteria', () => {
  it('makes a selection that says so, and never offers the criteria as a question', async () => {
    const { selectionId } = await t.walked({ kept: 30, matching: 2, dropped: 200, missed: 120 });
    const { check } = await linked(await digest(selectionId));
    expect(check.measurement.results).toEqual(['other']);
    const { prefill } = (await t.call('GET', `/api/scope-checks/${check.id}/prefill`)).body;
    expect(prefill.way).toBe('thresholds');
    const made = await t.call('POST', `/api/selections/${selectionId}/selections`, { ...prefill.settings, madeFor: { checkId: check.id } });
    expect(made.status, made.body.error).toBe(202);
    await t.settled();
    const { madeFor } = (await t.call('GET', `/api/selections/${made.body.selectionId}/made-for`)).body;
    expect(madeFor.about).toBe('criteria');
    const { form } = (await t.call('GET', `/api/selections/${made.body.selectionId}/question-form?made=1`)).body;
    expect(form.from).toBeFalsy();
  });
});
