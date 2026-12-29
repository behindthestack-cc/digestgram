// A digest's check waits for its button (#151): for a selection's own criteria it often can't tell, so
// nothing is spent on it unasked. One check for a selection, shown by each of its digests.

import fs from 'node:fs';
import { NONE_MATCHES, postsSent, scopeApp, type ScopeApp } from '../fixtures/scopeApp.js';
import { claudeStandIn } from '../helpers/claudeStandIn.js';
import { unzip } from '../helpers/unzip.js';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { appOf } from '../helpers/appOf.js';

let t: ScopeApp;
beforeAll(async () => {
  // As shipped: the check of a question starts by itself, that of a digest doesn't.
  fs.writeFileSync(process.env.CONFIG_PATH!, fs.readFileSync(process.env.CONFIG_PATH!, 'utf8').replace('\n  automaticDigest: true', ''));
  t = await scopeApp(async () => {
    const { registerRuns } = await import('../../src/server/api/runs.js');
    const { registerAnalyses } = await import('../../src/server/analyses/routes.js');
    const { registerScopeChecks } = await import('../../src/server/scopeCheck/routes.js');
    const { registerExport } = await import('../../src/server/export/routes.js');
    return appOf(registerRuns, registerAnalyses, registerScopeChecks, registerExport);
  });
});
beforeEach(() => t.gate.reset());

const linked = async (digestId: string) => (await t.call('GET', `/api/digests/${digestId}/scope-check`)).body;
const press = (digestId: string) => t.call('POST', `/api/digests/${digestId}/scope-check`, {});
const settings = (body: object) => t.call('POST', '/api/scope-check/settings', body);
const note = async (digestId: string) =>
  unzip((await t.app.inject({ method: 'GET', url: `/api/digests/${digestId}/export` })).rawPayload)['method.md']!.replaceAll('\\', '');

async function digest(selectionId: string): Promise<string> {
  const res = await t.call<{ runId: string }>('POST', `/api/selections/${selectionId}/digests`, {});
  expect(res.status, res.body.error).toBe(202);
  await t.settled();
  return t.db.getRun(res.body.runId)!.digestId!;
}

describe('a digest’s check', () => {
  it('is not made by itself: no request, the price beside the button, and the note says so', async () => {
    const { selectionId } = await t.walked();
    t.gate.reset();
    const id = await digest(selectionId);
    expect(t.gate.asks).toEqual([]);
    expect(await linked(id)).toMatchObject({ known: true, check: null, offer: { limitUsd: 0.03 } });
    expect(await note(id)).toContain('No check was made. A digest’s check is started by hand, and none was started.');
  });

  it('is not made by “Run now” either', async () => {
    const { projectId } = await t.walked();
    t.gate.reset();
    const { startRun } = await import('../../src/server/runNow.js');
    const run = await startRun(projectId, { thenRun: 'digest' });
    await vi.waitFor(() => expect(t.db.getRun(run.runId)!.status).toBe('done'), { timeout: 30_000 });
    await t.settled();
    expect(t.gate.asks).toEqual([]);
  });

  it('starts at the press, is the one check of every digest of its selection, and is in their notes', async () => {
    const { selectionId } = await t.walked();
    const first = await digest(selectionId);
    const second = await digest(selectionId);
    t.gate.reset();
    const release = t.gate.hold();
    const res = await press(first);
    expect(res.status, res.body.error).toBe(202);
    for (const id of [first, second]) expect(await linked(id)).toMatchObject({ why: null, check: { status: 'running', about: 'criteria' } });
    expect((await linked(first)).offer).toBeUndefined();
    // Pressed again, on the other digest: the same check.
    expect((await press(second)).body.checkId).toBe(res.body.checkId);
    release();
    await t.settled();
    for (const id of [first, second, await digest(selectionId)]) {
      const after = await linked(id);
      expect(after.check).toMatchObject({ id: res.body.checkId, status: 'done' });
      expect(after.offer).toBeUndefined();
      expect(await note(id)).toContain('Did the filter keep what its criteria ask for');
      expect(await note(id)).not.toContain('No check was made');
    }
    expect(t.db.listRuns().filter((r) => r.kind === 'scope_check' && r.selectionId === selectionId)).toHaveLength(1);
  });

  it('whose second model stopped halfway has its button again, and reads only the rest with what is left', async () => {
    const { selectionId } = await t.walked();
    const id = await digest(selectionId);
    t.gate.reset();
    t.gate.readerPlan = (n) => (n > 1 ? { status: 402 } : { usd: 0.01 });
    await press(id);
    await t.settled();
    const first = await linked(id);
    expect(first.check.reading.note).toBe('stopped');
    expect(first.offer.limitUsd).toBeCloseTo(0.02);
    t.gate.reset();
    await press(id);
    await t.settled();
    const after = await linked(id);
    expect(after.check.id).not.toBe(first.check.id);
    expect(after.check.reading).toMatchObject({ note: null, read: first.check.reading.planned });
    expect(after.offer).toBeUndefined();
    expect(t.gate.asks.filter((a) => a.kind === 'jev')).toEqual([]);
    expect(t.gate.asks.filter((a) => a.kind === 'reader')).toHaveLength(Math.ceil((first.check.reading.planned - first.check.reading.read) / 10));
  });

  it('on the Claude subscription reads at most 60 posts, over the button’s further attempts too', async () => {
    const claude = claudeStandIn();
    const { switchChatModels } = await import('../../src/server/appSettings.js');
    // Dropped with a doubt, so that the second model would read each of them.
    const { selectionId } = await t.walked({ kept: 300, dropped: 200, droppedAs: 0.4 }, { postsPerChannel: 600 });
    const id = await digest(selectionId);
    try {
      switchChatModels(true);
      // The button names no dollars, since Jev isn’t asked: the tokens of the 60 posts it reads at most.
      const { offer } = await linked(id);
      expect(offer).toMatchObject({ limitUsd: 0, readsUpTo: 60 });
      expect(offer.tokens).toBeGreaterThan(60 * 150);
      claude.play({ answers: [NONE_MATCHES, { fixture: 'weekly' }] });
      await press(id);
      await t.settled();
      expect((await linked(id)).check.reading).toMatchObject({ note: 'stopped', read: 10, leftPosts: 50 });
      claude.play({ answers: [NONE_MATCHES] });
      // The limit's time has passed.
      (await import('../../src/server/models/usageStop.js')).clearUsage();
      await press(id);
      await t.settled();
      expect(postsSent(claude)).toBe(50);
      expect((await linked(id)).check.reading).toMatchObject({ note: null, read: 60 });
    } finally {
      switchChatModels(false);
      claude.remove();
    }
  });

  it('is offered for a digest of a version without the check', async () => {
    const { selectionId } = await t.walked();
    const id = await digest(selectionId);
    const { getDb } = await import('../../src/server/sqlite.js');
    getDb().prepare('DELETE FROM checks_of_runs').run();
    expect(await linked(id)).toMatchObject({ known: false, offer: { limitUsd: 0.03 } });
    await press(id);
    await t.settled();
    expect(await linked(id)).toMatchObject({ known: true, check: { status: 'done' } });
  });

  it('can be tried again after it was cancelled or failed', async () => {
    const { selectionId } = await t.walked();
    const id = await digest(selectionId);
    const release = t.gate.hold();
    const first = await press(id);
    const run = t.db.listRuns().find((r) => r.kind === 'scope_check' && r.selectionId === selectionId)!;
    await t.call('POST', `/api/runs/${run.id}/cancel`);
    release();
    await t.settled();
    expect(await linked(id)).toMatchObject({ check: { status: 'cancelled' }, offer: { limitUsd: 0.03 } });
    const next = await press(id);
    await t.settled();
    expect(next.body.checkId).not.toBe(first.body.checkId);
    expect((await linked(id)).check).toMatchObject({ id: next.body.checkId, status: 'done' });
  });

  it('can be made again where the second model couldn’t be asked, and says so in each note', async () => {
    const { selectionId } = await t.walked();
    const id = await digest(selectionId);
    t.gate.readerStatus = 402;
    await press(id);
    await t.settled();
    expect(await linked(id)).toMatchObject({ check: { status: 'done', reading: { note: 'failed' } }, offer: { limitUsd: 0.03 } });
    expect(await note(id)).toContain('The second model couldn’t be asked');
    // With the second model switched off since, there is nothing to make it again with.
    const { getConfig } = await import('../../src/server/config.js');
    getConfig().scopeCheck.secondReader = false;
    try {
      expect((await linked(id)).offer).toBeUndefined();
    } finally {
      getConfig().scopeCheck.secondReader = true;
    }
    t.gate.reset();
    await press(id);
    await t.settled();
    const after = await linked(id);
    expect(after.offer).toBeUndefined();
    expect(after.check.reading.read).toBeGreaterThan(0);
    expect(await note(id)).not.toContain('couldn’t be asked');
  });

  it('says that the key is missing, and offers a free check where no second model reads', async () => {
    const { selectionId } = await t.walked();
    const id = await digest(selectionId);
    t.secrets.setSecret('llm.apiKey', null);
    const without = await linked(id);
    t.secrets.setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
    expect(without.offer).toBeUndefined();
    expect(without.why).toMatch(/OpenRouter/);
    const { getConfig } = await import('../../src/server/config.js');
    getConfig().scopeCheck.secondReader = false;
    try {
      expect((await linked(id)).offer).toEqual({ limitUsd: 0 });
      t.gate.reset();
      await press(id);
      await t.settled();
      expect(t.gate.asks).toEqual([]);
      expect((await linked(id)).check).toMatchObject({ status: 'done', costUsd: 0 });
    } finally {
      getConfig().scopeCheck.secondReader = true;
    }
  });

  it('has no button where none is possible, and says why', async () => {
    const { selectionId } = await t.walked();
    const { getDb } = await import('../../src/server/sqlite.js');
    getDb().prepare(`UPDATE selections SET snapshot = json_set(snapshot, '$.jev.enabled', json('{"origin":"recorded","recorded":false}')) WHERE id = ?`).run(selectionId);
    const id = await digest(selectionId);
    const after = await linked(id);
    expect(after.offer).toBeUndefined();
    expect(after.why).toContain('Jev was switched off');
    expect((await press(id)).status).toBe(400);
    // Also of a digest from before the check.
    getDb().prepare('DELETE FROM checks_of_runs').run();
    expect((await linked(id)).why).toContain('Jev was switched off');
    // And of one that was deleted while its page was open.
    expect(await press('dig_gone')).toMatchObject({ status: 404, body: { error: expect.stringContaining('The selection of this digest isn’t there any more') } });
  });

  it('starts by itself where the user says so: Settings or the project, and never where the check is off', async () => {
    const reads = () => t.gate.asks.filter((a) => a.kind === 'reader').length;
    const made = async (project: Record<string, unknown> = {}) => {
      const { selectionId } = await t.walked({}, project);
      t.gate.reset();
      await digest(selectionId);
      return reads() > 0;
    };
    expect((await settings({ automaticDigest: true })).body).toMatchObject({ automatic: true, automaticDigest: true });
    expect(await made()).toBe(true);
    expect(await made({ scopeCheck: { automaticDigest: false } })).toBe(false);
    expect(await made({ scopeCheck: { automatic: false } })).toBe(false);
    await settings({ automatic: false });
    expect(await made({ scopeCheck: { automaticDigest: true } })).toBe(false);
    await settings({ automatic: null, automaticDigest: null });
    expect(await made({ scopeCheck: { automaticDigest: true } })).toBe(true);
    expect(await made()).toBe(false);
  });
});

// Last in the file: each walk changes the invented posts of the ones after it.
describe('what a digest’s check is made with', () => {
  it('takes the limit of the selection’s project for its button and for its cost', async () => {
    const { selectionId } = await t.walked({}, { scopeCheck: { limitUsd: 0.07, automaticDigest: true } });
    const { digestCheckUsd } = await import('../../src/server/scopeCheck/ofCriteria.js');
    expect(await digestCheckUsd(selectionId)).toBe(0.07);
    const other = await t.walked({}, { scopeCheck: { limitUsd: 0.07 } });
    expect(await linked(await digest(other.selectionId))).toMatchObject({ offer: { limitUsd: 0.07 } });
  });

  it('says nothing of covered subjects where the criteria name none', async () => {
    const { selectionId } = await t.walked();
    const { getDb } = await import('../../src/server/sqlite.js');
    getDb().prepare(`UPDATE selections SET snapshot = json_set(snapshot, '$.criteria.coverage', json('{"origin":"recorded","recorded":[]}')) WHERE id = ?`).run(selectionId);
    const { body } = await press(await digest(selectionId));
    await t.settled();
    const { checkRecord } = await import('../../src/server/db/scopeChecks.js');
    expect(checkRecord(body.checkId)!.postQuestion).toContain('harbour life');
    expect(checkRecord(body.checkId)!.postQuestion).not.toContain('Covered');
  });
});
