// Where the page warns above an answer about its scope check, answer.md and answer.html say the same
// under their title. Without such a warning they are the files of an analysis that has no check.

import { scopeApp, type ScopeApp } from './fixtures/scopeApp.js';
import { unzip } from './helpers/unzip.js';
import { resultSentence } from '../src/shared/scopeCheckWords.js';
import type { LinkedCheck } from '../src/shared/linkedCheck.js';
import type { ScopeCheckView } from '../src/shared/scopeCheck.js';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { appOf } from './helpers/appOf.js';

// A check simulates its estimate: on a busy machine that takes seconds.
vi.setConfig({ testTimeout: 60_000 });

let t: ScopeApp;
beforeAll(async () => {
  t = await scopeApp(async () => {
    const { registerQuestions } = await import('../src/server/questions/routes.js');
    const { registerScopeChecks } = await import('../src/server/scopeCheck/routes.js');
    const { registerExport } = await import('../src/server/export/routes.js');
    const { checkForRun } = await import('../src/server/scopeCheck/attach.js');
    return appOf(registerQuestions(checkForRun), registerScopeChecks, registerExport);
  });
});
beforeEach(() => t.gate.reset());

const AFTER = 'The method note below has the numbers.';
const QUESTION = 'Who speaks of the wall?';
const MAY_MISS = { kept: 60, matching: 40, dropped: 60, missed: 20 };

const ask = async (selectionId: string, body: object = {}) =>
  (await t.call<{ analysisId: string }>('POST', `/api/selections/${selectionId}/analyses`, { question: QUESTION, ...body })).body.analysisId;
const asked = async (selectionId: string, body: object = {}) => {
  const id = await ask(selectionId, body);
  await t.settled();
  return id;
};
const linked = async (id: string): Promise<LinkedCheck> => (await t.call('GET', `/api/analyses/${id}/scope-check`)).body as never;

async function filesOf(id: string) {
  const res = await t.app.inject({ method: 'GET', url: `/api/analyses/${id}/export` });
  const files = unzip(res.rawPayload);
  return { md: files['answer.md']!, html: files['answer.html']! };
}

/** The two files up to the method note, which says of a check what it did before. */
const answerPart = ({ md, html }: { md: string; html: string }) => ({
  md: md.slice(0, md.indexOf('\n## Method note\n')),
  html: html.slice(0, html.indexOf('>Method note</h2>')),
});

/** What the same analysis gives when no check was made of it. */
async function withoutCheck(id: string) {
  const { getDb } = await import('../src/server/sqlite.js');
  getDb().prepare('DELETE FROM checks_of_runs WHERE run_id IN (SELECT id FROM runs WHERE analysis_id = ?)').run(id);
  expect((await linked(id)).known).toBe(false);
  return answerPart(await filesOf(id));
}

/** The line stands under the title of both files, once, and says what the page's warning says. */
async function expectLine(id: string) {
  const { check } = await linked(id);
  const line = `${resultSentence(check!.measurement, check!.about)} ${AFTER}`;
  const files = await filesOf(id);
  expect(files.md.replaceAll('\\', '').startsWith(`# ${QUESTION}\n\n${line}\n\n`), files.md.slice(0, 400)).toBe(true);
  // A paragraph of its own, which finds its direction from its own words and not from the answer's.
  expect(files.html).toContain(`>${QUESTION}</h1>\n<p dir="auto">${line}</p>\n`);
  expect(files.md.split(AFTER)).toHaveLength(2);
  return files;
}

describe('the answer’s files and a check that found a problem', () => {
  it.each([
    ['may_miss', MAY_MISS],
    ['other', { kept: 30, matching: 5, dropped: 40, missed: 30 }],
    ['too_little', { kept: 30, matching: 3, dropped: 30, missed: 4 }],
  ] as const)('say %s under the title', async (result, mix) => {
    const { selectionId } = await t.walked(mix);
    const id = await asked(selectionId);
    expect((await linked(id)).check!.measurement.results).toEqual([result]);
    const files = await expectLine(id);
    const line = files.md.split('\n\n')[1]!;
    const before = await withoutCheck(id);
    // Nothing else of them is different.
    expect(files.md.startsWith(before.md.replace(`# ${QUESTION}\n\n`, `# ${QUESTION}\n\n${line}\n\n`))).toBe(true);
  });

  it('count the answers given on the page, as the page does', async () => {
    const { selectionId } = await t.walked(MAY_MISS);
    const id = await asked(selectionId);
    const checkId = (await linked(id)).check!.id;
    const { check } = (await t.call<{ check: ScopeCheckView }>('GET', `/api/scope-checks/${checkId}`)).body;
    for (const { postId } of check.toJudge!) await t.call('POST', `/api/scope-checks/${checkId}/posts/${postId}/answer`, { matters: false });
    expect((await linked(id)).check!.measurement.results).not.toEqual(['may_miss']);
    expect((await filesOf(id)).md).not.toContain('may miss some posts that matter.\n');
    expect((await filesOf(id)).md.split('\n## Method note\n')[0]).not.toContain(AFTER);
    for (const { postId } of check.toJudge!) await t.call('POST', `/api/scope-checks/${checkId}/posts/${postId}/answer`, { matters: null });
    await expectLine(id);
  });
});

describe('the files of a repeated analysis whose check found a problem (#70)', () => {
  it('warn under the title, say what changed after the answer, and have both in the method note', async () => {
    const { selectionId } = await t.walked(MAY_MISS);
    const first = await asked(selectionId);
    const second = await asked(selectionId);
    const { setRefreshOf } = await import('../src/server/db/refreshLine.js');
    const { saveChangeAnswer } = await import('../src/server/db/changeAnswers.js');
    const at = '2026-03-01T10:00:00.000Z';
    setRefreshOf('analysis', second, { id: first, name: null, createdAt: at });
    const of = (id: string) => ({ id, createdAt: at, collection: 'Harbour', readOn: '2026-03-01' });
    saveChangeAnswer(second, { since: of(first), now: of(second), writtenAt: at, findingsAt: at, model: 'test/writer', costUsd: 0.01, counts: [], sections: [] });

    const { md } = await expectLine(second);
    const places = [AFTER, '\n## What changed since the earlier analysis\n', '\n## Method note\n', '\n### What is new\n', '\n### Does the question fit the selection'].map((words) => md.indexOf(words));
    expect(places, md).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });
});

describe('the answer’s files without such a warning', () => {
  const unchanged = async (id: string) => {
    const files = await filesOf(id);
    expect(`${files.md}${files.html}`).not.toContain(AFTER);
    const now = answerPart(files);
    expect(now).toEqual(await withoutCheck(id));
  };

  it('are unchanged where the question fits', async () => {
    const { selectionId } = await t.walked();
    const id = await asked(selectionId);
    expect((await linked(id)).check!.measurement.results).toEqual(['fits']);
    await unchanged(id);
  });

  it('are unchanged where two or more results are open', async () => {
    const { selectionId } = await t.walked({ kept: 60, matching: 50, dropped: 200, missed: 2 });
    await t.call('POST', `/api/selections/${selectionId}/scope-checks`, { question: QUESTION, columns: [], selected: 20, leftOut: 20, seed: 7 });
    await t.settled();
    const id = await asked(selectionId);
    expect((await linked(id)).check!.measurement.results.length).toBeGreaterThan(1);
    await unchanged(id);
  });

  it('are unchanged where the check was switched off', async () => {
    const { selectionId } = await t.walked(MAY_MISS);
    const id = await asked(selectionId, { scopeCheck: false });
    expect((await linked(id)).why).not.toBeNull();
    await unchanged(id);
  });

  it('are unchanged where the check failed', async () => {
    const { selectionId } = await t.walked(MAY_MISS);
    t.gate.jevStatus = 401;
    const id = await asked(selectionId);
    expect((await linked(id)).check!.status).toBe('failed');
    await unchanged(id);
  });

  it('are unchanged while the check is still running', async () => {
    const { selectionId } = await t.walked(MAY_MISS);
    const release = t.gate.hold();
    const id = await ask(selectionId);
    await vi.waitFor(async () => {
      expect((await linked(id)).check).toMatchObject({ status: 'running' });
      expect(t.db.listRuns().some((r) => r.status === 'running' && r.kind === 'question')).toBe(false);
    });
    const files = await filesOf(id);
    expect(`${files.md}${files.html}`).not.toContain(AFTER);
    release();
    await t.settled();
  });

  // “None was made” is what withoutCheck leaves; tests/export.api.test.ts holds those files.
});
