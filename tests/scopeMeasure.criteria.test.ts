import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { scopeApp, type ScopeApp } from './fixtures/scopeApp.js';
import { appOf } from './helpers/appOf.js';

/** The measurement's one check of a selection's criteria (#151) is the one a digest of it gets. */
let t: ScopeApp;
let criteriaModule: typeof import('../scripts/scopeMeasure/criteria.js');
let storeModule: typeof import('../scripts/scopeMeasure/store.js');
beforeAll(async () => {
  t = await scopeApp(async () => {
    const { registerAnalyses } = await import('../src/server/analyses/routes.js');
    const { registerScopeChecks } = await import('../src/server/scopeCheck/routes.js');
    return appOf(registerAnalyses, registerScopeChecks);
  });
  criteriaModule = await import('../scripts/scopeMeasure/criteria.js');
  storeModule = await import('../scripts/scopeMeasure/store.js');
});

const appOn = (automatic: boolean | null) => t.call('POST', '/api/scope-check/settings', { automatic });

describe('the check of the criteria', { timeout: 60_000 }, () => {
  it('is made once by the app, stored with what it cost, and shown again without a request', async () => {
    const { selectionId } = await t.walked();
    await appOn(false);
    const res = await t.call<{ runId: string }>('POST', `/api/selections/${selectionId}/digests`, {});
    await t.settled();
    const digestId = t.db.getRun(res.body.runId)!.digestId!;
    await appOn(null);
    t.gate.reset();
    const store = storeModule.openStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'criteria-')), 'store.jsonl'));
    const { postsOfSelection } = await import('../src/server/db/scopeChecks.js');
    const step = { store, selectionId, kept: postsOfSelection(selectionId).filter((p) => p.jev?.keep === true).length, maxUsd: 1, estimate: false, log: () => {} };

    expect(await criteriaModule.criteriaStep({ ...step, estimate: true })).toBe(true);
    expect(store.lines()).toEqual([]);
    await expect(criteriaModule.criteriaStep({ ...step, kept: step.kept + 1 })).rejects.toThrow('isn’t the one meant');
    await expect(criteriaModule.criteriaStep({ ...step, maxUsd: 0.01 })).rejects.toThrow('over the limit');

    expect(await criteriaModule.criteriaStep(step)).toBe(true);
    const app = (await t.call('GET', `/api/digests/${digestId}/scope-check`)).body.check;
    const stored = criteriaModule.storedCriteria(store)!;
    expect(app.about).toBe('criteria');
    expect(stored).toMatchObject({ results: app.measurement.results, read: app.reading.read, planned: app.reading.planned });
    expect(stored.sentences.join(' ')).not.toContain('harbour life');
    expect(store.answers('read', 'criteria').size).toBe(app.reading.read);
    expect(store.spent()).toBeCloseTo(app.costUsd, 10);
    expect(t.gate.asks.filter((a) => a.kind === 'jev')).toEqual([]);

    t.gate.reset();
    expect(await criteriaModule.criteriaStep(step)).toBe(true);
    expect(t.gate.asks).toEqual([]);
    expect(store.lines()).toHaveLength(2);
  });
});
