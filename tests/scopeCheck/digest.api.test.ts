// The check of a digest (#148): of the selection's own criteria, from Jev's stored answers, beside
// the digest, which it changes in nothing.

import { scopeApp, type ScopeApp } from '../fixtures/scopeApp.js';
import { unzip } from '../helpers/unzip.js';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { appOf } from '../helpers/appOf.js';

let t: ScopeApp;
let sent: { model: string; system: string; user: string }[] = [];
beforeAll(async () => {
  t = await scopeApp(async () => {
    const { registerNewSelection } = await import('../../src/server/api/newSelection.js');
    const { registerAnalyses } = await import('../../src/server/analyses/routes.js');
    const { registerQuestionForm } = await import('../../src/server/questions/formRoutes.js');
    const { registerScopeChecks } = await import('../../src/server/scopeCheck/routes.js');
    const { registerWayOut } = await import('../../src/server/scopeCheck/wayOutRoutes.js');
    const { registerDigests } = await import('../../src/server/analyses/digestRoutes.js');
    const { registerExport } = await import('../../src/server/export/routes.js');
    const { registerRefresh } = await import('../../src/server/refresh/routes.js');
    return appOf(registerNewSelection, registerAnalyses, registerQuestionForm, registerScopeChecks, registerWayOut, registerDigests, registerExport, registerRefresh);
  });
  const llm = await import('../../src/server/llm.js');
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

describe('a digest', () => {
  it('gets the check of its selection’s criteria: nothing is asked of Jev, and the second model reads', async () => {
    const { selectionId } = await t.walked();
    t.gate.reset();
    const after = await linked(await digest(selectionId));
    expect(after).toMatchObject({ known: true, why: null, check: { status: 'done', about: 'criteria' } });
    expect(after.ownWriter).toBeUndefined();
    expect(t.gate.asks.filter((a) => a.kind === 'jev')).toEqual([]);
    expect(t.gate.asks.filter((a) => a.kind === 'reader').length).toBeGreaterThan(0);
    // Half of the app’s requests at once, so that the next digest isn’t slowed.
    expect(t.gate.readerAtOnce).toBe(2);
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

  it('says why it has none where the check is switched off for the project', async () => {
    const { selectionId } = await t.walked({}, { scopeCheck: { automatic: false } });
    t.gate.reset();
    expect(await linked(await digest(selectionId))).toMatchObject({ check: null, why: 'The check is switched off for this project.' });
    expect(t.gate.asks).toEqual([]);
  });

  it('has the check when “Run now” writes it', async () => {
    const { projectId } = await t.walked();
    const { startRun } = await import('../../src/server/runNow.js');
    const run = await startRun(projectId, { thenRun: 'digest' });
    await vi.waitFor(() => expect(t.db.getRun(run.runId)!.status).toBe('done'), { timeout: 30_000 });
    await t.settled();
    expect((await linked(t.db.getRun(run.runId)!.digestId!)).check).toMatchObject({ status: 'done', about: 'criteria' });
  });

  it('writes in the method note what was found, and that it isn’t about the writer’s own instructions', async () => {
    // Everything the criteria ask for was kept, and every kept post matches: “fits” whatever the seed of the
    // app's own draw picks to be read. With a few that don't, or a few left out, the seed decides.
    const { selectionId } = await t.walked({ matching: 70, missed: 0 }, { digestInstructions: 'Write it as a short letter.' });
    const id = await digest(selectionId);
    expect((await linked(id)).ownWriter).toBe(true);
    const res = await t.app.inject({ method: 'GET', url: `/api/digests/${id}/export` });
    const note = unzip(res.rawPayload)['method.md']!.replaceAll('\\', '');
    expect(note).toContain('Did the filter keep what its criteria ask for');
    expect(note).toContain('The filter kept what its criteria ask for.');
    expect(note).toContain('This check is about the selection’s criteria, not about the instructions you gave the writer.');
  });

  it('forgets what it kept of the check when it is deleted', async () => {
    const { selectionId } = await t.walked();
    const id = await digest(selectionId);
    const { getDb } = await import('../../src/server/sqlite.js');
    const runId = t.db.listRuns().find((r) => r.digestId === id)!.id;
    const kept = () => getDb().prepare('SELECT count(*) AS n FROM checks_of_runs WHERE run_id = ?').get(runId);
    expect(kept()).toMatchObject({ n: 1 });
    await t.call('DELETE', `/api/digests/${id}`);
    expect(kept()).toMatchObject({ n: 0 });
    expect((await linked(id)).known).toBe(false);
  });

  it.each([
    [401, 'OpenRouter refused the key'],
    [402, 'the OpenRouter account has no credit'],
    [429, 'OpenRouter says there are too many requests'],
  ])('stands on Jev’s answers where the second model is refused with status %i, and the next digest has it read again', async (status, why) => {
    const { selectionId } = await t.walked();
    t.gate.reset();
    t.gate.readerStatus = status;
    const read = async () => {
      const { check } = await linked(await digest(selectionId));
      return (await t.call('GET', `/api/scope-checks/${check.id}`)).body.check;
    };
    const first = await read();
    expect(first).toMatchObject({ status: 'done', reading: { read: 0, note: 'failed', why }, measurement: { state: 'measured' } });
    // No further request is sent where each would be refused.
    const refused = t.gate.asks.filter((a) => a.kind === 'reader').length;
    if (status === 429) expect(refused).toBeGreaterThan(1);
    else expect(refused).toBe(1);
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
    (await import('../../src/server/atStart.js')).failInterruptedRuns(); // what the next start does
    const stopped = (await linked(id)).check;
    expect(stopped).toMatchObject({ status: 'failed' });
    release();
    await new Promise((r) => setTimeout(r, 50));
    const next = (await linked(await digest(selectionId))).check;
    expect(next).toMatchObject({ status: 'done' });
    expect(next.id).not.toBe(stopped.id);
  });

  it('counts no post as answered that Jev gave no answer for', async () => {
    const { selectionId } = await t.walked();
    const { getDb } = await import('../../src/server/sqlite.js');
    const lost = (reason: string, posts: number) =>
      getDb()
        .prepare(
          `UPDATE selection_posts SET jev_json = json_object('relevance', 0, 'signal', 0, 'kind', NULL, 'keep', json('false'), 'reason', ?)
           WHERE selection_id = ? AND post_id IN (SELECT post_id FROM selection_posts WHERE selection_id = ? AND json_extract(jev_json, '$.keep') = 0
             AND json_extract(jev_json, '$.reason') NOT IN ('jev_error', 'jev_refusal') LIMIT ?)`,
        )
        .run(reason, selectionId, selectionId, posts);
    lost('jev_error', 5);
    lost('jev_refusal', 3);
    const { leftOut } = (await linked(await digest(selectionId))).check.measurement;
    expect([leftOut.posts, leftOut.answered, leftOut.refused]).toEqual([40, 32, 3]);
  });

  it('doesn’t name a model where nobody knows which one judged', async () => {
    const { selectionId } = await t.walked();
    const { getDb } = await import('../../src/server/sqlite.js');
    getDb().prepare(`UPDATE selections SET snapshot = json_set(snapshot, '$.jev.model', json('{"origin":"unknown"}')) WHERE id = ?`).run(selectionId);
    expect((await linked(await digest(selectionId))).check.model).toBe('Jev');
  });

  it('pays for no post a second time when its check is made again', async () => {
    const { selectionId } = await t.walked();
    const { check } = await linked(await digest(selectionId));
    const { getDb } = await import('../../src/server/sqlite.js');
    getDb().prepare("UPDATE scope_checks SET status = 'failed', result_json = NULL WHERE id = ?").run(check.id);
    t.gate.reset();
    const again = (await linked(await digest(selectionId))).check;
    expect(again).toMatchObject({ status: 'done', measurement: { read: check.measurement.read } });
    expect(again.id).not.toBe(check.id);
    expect(t.gate.asks).toEqual([]);
  });

  it('two at once have one check', async () => {
    const { selectionId } = await t.walked();
    const { checkForDigest } = await import('../../src/server/scopeCheck/ofCriteria.js');
    const ids = [await digest(selectionId), await digest(selectionId)];
    const { getDb } = await import('../../src/server/sqlite.js');
    getDb().prepare('DELETE FROM checks_of_runs').run();
    getDb().prepare('DELETE FROM scope_checks').run();
    for (const id of ids) checkForDigest(t.db.listRuns().find((r) => r.digestId === id)!.id, selectionId);
    await t.settled();
    const [a, b] = [await linked(ids[0]!), await linked(ids[1]!)];
    expect(a.check.id).toBe(b.check.id);
  });

  it('is never the check of a question, however close it is', async () => {
    const { selectionId } = await t.walked();
    await digest(selectionId);
    const found = (await t.call('POST', `/api/selections/${selectionId}/scope-checks/find`, { question: 'harbour life', columns: [] })).body;
    expect(found).toEqual({ check: null, matches: false });
  });

  it('says why it has none where the selection was chosen by hand from findings, and where to make a check', async () => {
    const { selectionId } = await t.walked();
    const { getDb } = await import('../../src/server/sqlite.js');
    // As the snapshot of such a selection records it.
    const recorded = { selectionId: 'sel_x', analysisId: 'ana_x', question: 'q', chosen: 'marked', filter: '', filterWords: '', findings: 1, posts: 1, withoutPost: 0, excludedLeftOut: 0 };
    getDb().prepare("UPDATE selections SET snapshot = json_set(snapshot, '$.version', 3, '$.startedFrom', json(?)) WHERE id = ?").run(JSON.stringify({ origin: 'recorded', recorded }), selectionId);
    t.gate.reset();
    expect(await linked(await digest(selectionId))).toMatchObject({ check: null, why: expect.stringMatching(/chosen from findings.*Make a check of the selection the findings came from\./) });
    expect(t.gate.asks).toEqual([]);
  });
});

describe('a digest’s check whose second model stopped halfway', () => {
  it('goes on for the next digest with what is left; for a refresh, whose posts are new, it has the whole limit', async () => {
    const { selectionId } = await t.walked();
    t.gate.reset();
    t.gate.readerPlan = (n) => (n > 1 ? { status: 402 } : { usd: 0.01 });
    const first = await linked(await digest(selectionId));
    expect(first.check.reading).toMatchObject({ note: 'stopped' });
    const { collectionId } = t.db.selectionRecord(selectionId)!;
    const { lines } = (await t.call('POST', `/api/collections/${collectionId}/refresh/preview`, {})).body;
    expect(lines.find((l: { kind: string }) => l.kind === 'digest').checkUsd).toBe(0.03);
    t.gate.reset();
    const next = await linked(await digest(selectionId));
    expect(next.check.id).not.toBe(first.check.id);
    expect(next.check.reading).toMatchObject({ note: null, read: first.check.reading.planned });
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

describe('a check of criteria that isn’t sure', () => {
  it('says that a larger sample wouldn’t settle it, and offers none', async () => {
    // A quarter of what the criteria ask for was left out, near the border between two results. The app
    // draws its sample with a seed of its own choosing: this case stays open with any of them.
    const { selectionId } = await t.walked({ kept: 80, matching: 60, dropped: 160, missed: 20 });
    await t.call('POST', `/api/selections/${selectionId}/digests`, {});
    await t.settled();
    const digestId = t.db.listRuns().find((r) => r.selectionId === selectionId && r.digestId)!.digestId!;
    const { check } = await linked(digestId);
    const view = (await t.call('GET', `/api/scope-checks/${check.id}`)).body.check;
    expect(view.measurement.results.length).toBeGreaterThan(1);
    expect(view).toMatchObject({ moreWontSettle: true, larger: null });
  });
});

describe('a digest’s check before it begins', () => {
  it('starts none without a key, or where it is deleted before its check begins', async () => {
    const { getDb } = await import('../../src/server/sqlite.js');
    const { checkForDigest } = await import('../../src/server/scopeCheck/ofCriteria.js');
    const { warm } = await import('../../src/server/scopeCheck/facts.js');
    /** A digest written while the check was off: none is kept of its selection. */
    const without = async () => {
      const { selectionId } = await t.walked();
      await appOn(false);
      const id = await digest(selectionId);
      await appOn(null);
      await warm(selectionId);
      return { selectionId, runId: t.db.listRuns().find((r) => r.digestId === id)!.id };
    };
    const kept = (runId: string) => getDb().prepare('SELECT check_id, why FROM checks_of_runs WHERE run_id = ?').get(runId);
    const first = await without();
    const second = await without();

    t.secrets.setSecret('llm.apiKey', null);
    checkForDigest(first.runId, first.selectionId);
    // What is kept with the digest: the route alone would name a missing key too.
    await vi.waitFor(() => expect(kept(first.runId)).toMatchObject({ check_id: null, why: expect.stringContaining('OpenRouter key') }));
    t.secrets.setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');

    checkForDigest(first.runId, first.selectionId);
    getDb().prepare('DELETE FROM checks_of_runs WHERE run_id = ?').run(first.runId); // as the deletion of its digest does
    // Started after it, with the same steps to go: once this one has its check, the first has ended.
    checkForDigest(second.runId, second.selectionId);
    await vi.waitFor(() => expect(kept(second.runId)).toMatchObject({ check_id: expect.any(String) }));
    expect(t.db.listRuns().filter((r) => r.kind === 'scope_check' && r.selectionId === first.selectionId)).toEqual([]);
    await t.settled();
  });
});
