// The check of a question (#148): every start uses that of its pair or starts one beside itself, the
// link stands beside the snapshot, and the analysis never waits for it.

import { scopeApp, type ScopeApp } from '../fixtures/scopeApp.js';
import { unzip } from '../helpers/unzip.js';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { appOf } from '../helpers/appOf.js';

let t: ScopeApp;
beforeAll(async () => {
  t = await scopeApp(async () => {
    const { registerQuestions } = await import('../../src/server/questions/routes.js');
    const { registerFollowUp } = await import('../../src/server/questions/toSelectionRoutes.js');
    const { registerPrompts } = await import('../../src/server/api/prompts.js');
    const { registerScopeChecks } = await import('../../src/server/scopeCheck/routes.js');
    const { registerExport } = await import('../../src/server/export/routes.js');
    const { checkForRun } = await import('../../src/server/scopeCheck/attach.js');
    return appOf(registerQuestions(checkForRun), registerFollowUp, registerPrompts, registerScopeChecks, registerExport);
  });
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
    await vi.waitFor(async () => expect((await linked(res.body.analysisId)).check).toMatchObject({ status: 'running' }));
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

  it('switched off on the form: not a single request, and the reason is kept', async () => {
    const { selectionId } = await t.walked();
    const res = await ask(selectionId, { question: 'Who?', scopeCheck: false });
    await t.settled();
    expect(await linked(res.body.analysisId)).toMatchObject({ check: null, why: 'The check was switched off for this question.' });
    expect(t.gate.asks).toEqual([]);
    expect(checks().filter((r) => r.selectionId === selectionId)).toEqual([]);
  });

  it('says why none was made where the app or the project has it off', async () => {
    const { selectionId } = await t.walked({}, { scopeCheck: { automatic: false } });
    const res = await ask(selectionId, { question: 'Who?' });
    await t.settled();
    expect((await linked(res.body.analysisId)).why).toBe('The check is switched off for this project.');
  });

  it('says what a check found that is there already, also where it is switched off now', async () => {
    const { selectionId } = await t.walked({}, { scopeCheck: { automatic: false } });
    const byHand = await t.call('POST', `/api/selections/${selectionId}/scope-checks`, { question: 'Who speaks of the wall?', columns: [], postQuestion: 'Is a wall named?' });
    await t.settled();
    t.gate.reset();
    for (const scopeCheck of [true, false]) {
      const res = await ask(selectionId, { question: 'Who speaks of the wall?', scopeCheck });
      await t.settled();
      expect(await linked(res.body.analysisId)).toMatchObject({ why: null, check: { id: byHand.body.checkId, status: 'done' } });
    }
    expect(t.gate.asks).toEqual([]);
  });

  it('starts its own check where a newer question of the form cancelled the one of its pair', async () => {
    const { selectionId } = await t.walked();
    const release = t.gate.hold();
    const auto = (question: string) => t.call('POST', `/api/selections/${selectionId}/scope-checks/auto`, { question, columns: [] });
    const first = await auto('Who speaks of the lamp?');
    await auto('Who speaks of the crane?');
    const res = await ask(selectionId, { question: 'Who speaks of the lamp?' });
    release();
    await t.settled();
    const { check } = await linked(res.body.analysisId);
    expect(check.status).toBe('done');
    expect(check.id).not.toBe(first.body.checkId);
  });

  it('says why where its check can’t be started, and is answered', async () => {
    const { selectionId } = await t.walked();
    const { getDb } = await import('../../src/server/sqlite.js');
    getDb().exec("CREATE TRIGGER broken BEFORE INSERT ON scope_checks BEGIN SELECT RAISE(ABORT, 'broken on purpose'); END");
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    const res = await ask(selectionId, { question: 'Who speaks of the wall?' });
    await t.settled();
    getDb().exec('DROP TRIGGER broken');
    expect(await linked(res.body.analysisId)).toMatchObject({ check: null, why: 'The check couldn’t be started.' });
    expect(t.db.getRun(res.body.runId)!.status).toBe('done');
  });

  it('starts none for a question that is deleted before its check begins', async () => {
    const { selectionId } = await t.walked();
    const { runId } = (await ask(selectionId, { question: 'Who speaks of the net?', scopeCheck: false })).body;
    await t.settled();
    const { getDb } = await import('../../src/server/sqlite.js');
    const forget = () => getDb().prepare('DELETE FROM checks_of_runs WHERE run_id = ?').run(runId);
    forget();
    const before = checks().length;
    (await import('../../src/server/scopeCheck/attach.js')).checkForRun(runId, selectionId, { question: 'Who speaks of the net?', columns: [], cited: false, off: false, aboutComments: false });
    forget(); // as the deletion of its analysis does
    await new Promise((r) => setTimeout(r, 100));
    expect(checks()).toHaveLength(before);
    expect(getDb().prepare('SELECT 1 FROM checks_of_runs WHERE run_id = ?').get(runId)).toBeUndefined();
  });

  it('after a server that stopped before the check could start says so', async () => {
    const { selectionId } = await t.walked();
    const res = await ask(selectionId, { question: 'Who?', scopeCheck: false });
    await t.settled();
    (await import('../../src/server/sqlite.js')).getDb().prepare('UPDATE checks_of_runs SET why = NULL WHERE run_id = ?').run(res.body.runId);
    (await import('../../src/server/atStart.js')).failInterruptedRuns();
    expect((await linked(res.body.analysisId)).why).toBe('The server stopped before the check could start.');
  });

  it('keeps a failed check as a note, and the question is answered', async () => {
    const { selectionId } = await t.walked();
    t.gate.fails = 'storm';
    const res = await ask(selectionId, { question: 'Who speaks of the storm?' });
    await t.settled();
    expect((await linked(res.body.analysisId)).check).toMatchObject({ status: 'failed', error: expect.any(String) });
    const run = t.db.getRun(res.body.runId)!;
    expect(run.status, run.error ?? '').toBe('done');
    // The same question again takes that check: a failed one isn't made anew by itself.
    const made = checks().length;
    t.gate.reset();
    const again = await ask(selectionId, { question: 'Who speaks of the storm?' });
    await t.settled();
    expect((await linked(again.body.analysisId)).check).toMatchObject({ status: 'failed' });
    expect(checks()).toHaveLength(made);
    expect(t.gate.asks).toEqual([]);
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
    (await import('../../src/server/sqlite.js')).getDb().prepare('DELETE FROM scope_checks WHERE id = ?').run(id);
    expect((await linked(res.body.analysisId)).check).toMatchObject({ id, status: 'done', measurement: { results: ['fits'] } });
  });

  it('after a server that stopped in the middle says that the check failed', async () => {
    const { selectionId } = await t.walked();
    const release = t.gate.hold();
    const res = await ask(selectionId, { question: 'Who speaks of the net?' });
    await vi.waitFor(async () => expect((await linked(res.body.analysisId)).check).toMatchObject({ status: 'running' }));
    const { failInterruptedRuns } = await import('../../src/server/atStart.js');
    failInterruptedRuns();
    expect((await linked(res.body.analysisId)).check).toMatchObject({ status: 'failed', error: expect.stringMatching(/server stopped/) });
    release();
    await new Promise((r) => setTimeout(r, 200));
  });
});

describe('a question that starts without the form', () => {
  const QUAY = { question: 'Who speaks of the quay?', columns: [] };
  const savedPrompt = async (name: string) => (await t.call('POST', '/api/prompts', { name, values: QUAY })).body.prompt.id as string;

  it('has its check when “Run now” asks a saved prompt, and the run never waits for it', async () => {
    const id = await savedPrompt('Quay');
    const { projectId, selectionId } = await t.walked();
    const release = t.gate.hold();
    const { startRun } = await import('../../src/server/runNow.js');
    const walk = await startRun(projectId, { thenRun: id });
    const questionRun = () => t.db.listRuns().find((r) => r.kind === 'question' && r.projectId === projectId);
    await vi.waitFor(() => expect(questionRun()?.status, t.db.getRun(walk.runId)!.error ?? '').toBe('done'), { timeout: 30_000 });
    const asked = questionRun()!;
    release();
    await t.settled();
    expect(asked.selectionId).not.toBe(selectionId);
    expect((await linked(asked.analysisId!)).check).toMatchObject({ status: 'done' });
  });

  /** A first answer whose readers cite the first post of each request. */
  async function answered(selectionId: string, question: string) {
    const llm = await import('../../src/server/llm.js');
    const chat = vi.mocked(llm.chat).getMockImplementation()!;
    vi.mocked(llm.chat).mockImplementation(async (opts) => {
      const given = String(opts.system).includes('search words') ? undefined : (JSON.parse(opts.user) as { posts?: { post: number; text: string }[] }).posts;
      if (!given) return chat(opts);
      const [p] = given;
      const text = JSON.stringify({ findings: [{ post: p!.post, quote: p!.text.slice(0, p!.text.indexOf(':')), translation: 't', values: {} }] });
      return { text, usage: { inputTokens: 100, outputTokens: 20, costUsd: 0.0001 }, model: 'test/reader' };
    });
    const first = await ask(selectionId, { question, scopeCheck: false });
    await t.settled();
    vi.mocked(llm.chat).mockImplementation(chat);
    t.gate.reset();
    return first.body.analysisId;
  }

  it('has none for a question of cited posts, and says that it reads those', async () => {
    const { selectionId } = await t.walked();
    const only = { kind: 'analysis', id: await answered(selectionId, 'Who speaks of the boat?') };
    const res = await ask(selectionId, { question: 'Who speaks of the ferry?', only });
    expect(res.status, res.body.error).toBe(202);
    await t.settled();
    expect((await linked(res.body.analysisId)).why).toMatch(/only the posts a result cites/);
    expect(t.gate.asks).toEqual([]);
  });

  it('has none on a selection chosen by hand from findings, and says why', async () => {
    const { selectionId } = await t.walked();
    const from = await answered(selectionId, 'Who speaks of the market?');
    const chosen = await t.call('POST', `/api/analyses/${from}/selection`, { filter: '' });
    expect(chosen.status, chosen.body.error).toBe(201);
    const res = await ask(chosen.body.selectionId, { question: 'Who speaks of the quay?' });
    await t.settled();
    expect((await linked(res.body.analysisId)).why).toMatch(/chosen from findings/);
    expect(t.gate.asks).toEqual([]);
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
    (await import('../../src/server/sqlite.js')).getDb().prepare('DELETE FROM checks_of_runs').run();
    expect(await methodOf(res.body.analysisId)).toContain('No check was made: the version of the app that made this result didn’t have one.');
  });
});

describe('the requests at once of a check', () => {
  const atOnce = async (path: string) => {
    const { selectionId } = await t.walked({ kept: 100, matching: 50, dropped: 200, missed: 3 });
    t.gate.reset();
    await t.call('POST', `/api/selections/${selectionId}/${path}`, { question: 'Who?', columns: [], words: ['harbour'] });
    await t.settled();
    return [t.gate.atOnce, t.gate.readerAtOnce];
  };

  it('are half of the app’s where nobody asked for it, so that readers aren’t slowed', async () => {
    // Of Jev, then of the second model.
    expect(await atOnce('scope-checks/auto')).toEqual([2, 2]);
    expect(await atOnce('scope-checks')).toEqual([4, 4]);
  });
});
