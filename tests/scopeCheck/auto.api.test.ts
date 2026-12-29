// The check that starts by itself (#148): one for ten pauses, never the same one again, and none where
// it is switched off.

import { scopeApp, type ScopeApp } from '../fixtures/scopeApp.js';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { numbersSentence, rareSentence } from '../../src/shared/scopeCheckWords.js';
import { appOf } from '../helpers/appOf.js';

let t: ScopeApp;
beforeAll(async () => {
  t = await scopeApp(async () => {
    const { registerProjects } = await import('../../src/server/api/projects.js');
    const { registerRuns } = await import('../../src/server/api/runs.js');
    const { registerScopeChecks } = await import('../../src/server/scopeCheck/routes.js');
    const { registerDeletion } = await import('../../src/server/api/deletion.js');
    return appOf(registerProjects, registerRuns, registerScopeChecks, registerDeletion);
  });
});
beforeEach(() => t.gate.reset());

const asked = (question: string) => ({ question, columns: [] });
const auto = (selectionId: string, question: string) =>
  t.call<{ state: string; checkId: string | null }>('POST', `/api/selections/${selectionId}/scope-checks/auto`, asked(question));
const checkView = async (id: string) => (await t.call('GET', `/api/scope-checks/${id}`)).body.check;

describe('ten pauses in typing', () => {
  it('make one finished check, and every cancelled one sent no more than its first request', async () => {
    const { selectionId } = await t.walked();
    const release = t.gate.hold();
    const ids: string[] = [];
    for (let i = 1; i <= 10; i++) {
      const res = await auto(selectionId, `Who speaks about the wall, take ${i}?`);
      expect(res.status).toBe(200);
      expect(res.body.state).toBe('started');
      ids.push(res.body.checkId!);
      await new Promise((r) => setTimeout(r, 30));
    }
    release();
    await t.settled();
    const views = await Promise.all(ids.map(checkView));
    expect(views.map((v) => v.status)).toEqual([...Array(9).fill('cancelled'), 'done']);
    // The first request of each cancelled one asks for search words; only the last one went on.
    expect(t.gate.asks.filter((a) => a.kind === 'chat')).toHaveLength(10);
    const jev = t.gate.asks.filter((a) => a.kind === 'jev');
    expect(jev.every((a) => a.question.includes('take 10?'))).toBe(true);
    expect(jev.length).toBeGreaterThan(0);
  });

  it('send a single Jev request first where no search words are asked for', async () => {
    const { selectionId } = await t.walked({ kept: 100, matching: 50, dropped: 200, missed: 3 });
    const own = (question: string) => t.call('POST', `/api/selections/${selectionId}/scope-checks/auto`, { ...asked(question), words: ['harbour'] });
    const release = t.gate.hold();
    const first = await own('Who mends the nets?');
    await new Promise((r) => setTimeout(r, 100));
    expect(t.gate.asks.map((a) => a.kind)).toEqual(['jev']);
    await own('Who sails at night?');
    release();
    await t.settled();
    expect((await checkView(first.body.checkId!)).status).toBe('cancelled');
    expect(t.gate.asks.filter((a) => a.question.includes('mends'))).toHaveLength(1);
  });
});

describe('a question that has a check', () => {
  it('is never asked again by itself: not with a result, not after a failure, not after the user cancelled it', async () => {
    const { selectionId } = await t.walked();
    const done = await auto(selectionId, 'Who speaks of the pier?');
    await t.settled();
    t.gate.reset();
    expect((await auto(selectionId, 'Who speaks of the pier?')).body).toEqual({ state: 'known', checkId: done.body.checkId });

    t.gate.fails = 'storm';
    const failed = await auto(selectionId, 'Who speaks of the storm?');
    await t.settled();
    expect((await checkView(failed.body.checkId!)).status).toBe('failed');
    t.gate.reset();
    expect((await auto(selectionId, 'Who speaks of the storm?')).body.state).toBe('known');

    const release = t.gate.hold();
    const stopped = await auto(selectionId, 'Who speaks of the bridge?');
    const run = (await checkView(stopped.body.checkId!)).runId;
    await t.call('POST', `/api/runs/${run}/cancel`);
    release();
    await t.settled();
    t.gate.reset();
    expect((await auto(selectionId, 'Who speaks of the bridge?')).body.state).toBe('known');
    expect(t.gate.asks).toEqual([]);
  });

  it('is asked again by itself when a newer question had taken its place', async () => {
    const { selectionId } = await t.walked();
    const release = t.gate.hold();
    const first = await auto(selectionId, 'Who speaks of the ferry?');
    await auto(selectionId, 'Who speaks of the market?');
    release();
    await t.settled();
    const again = await auto(selectionId, 'Who speaks of the ferry?');
    expect(again.body.state).toBe('started');
    expect(again.body.checkId).not.toBe(first.body.checkId);
    await t.settled();
  });

  it('is asked again at once where the one it cancelled still waits for its first request', async () => {
    const { selectionId } = await t.walked();
    const release = t.gate.hold();
    const first = await auto(selectionId, 'Who speaks of the dredger?');
    await auto(selectionId, 'Who speaks of the lamp?');
    const back = await auto(selectionId, 'Who speaks of the dredger?');
    expect(back.body.state).toBe('started');
    release();
    await t.settled();
    expect((await checkView(first.body.checkId!)).status).toBe('cancelled');
    expect((await checkView(back.body.checkId!)).status).toBe('done');
    // What the page shows beside the question is the one that went on.
    const { check } = (await t.call('POST', `/api/selections/${selectionId}/scope-checks/find`, asked('Who speaks of the dredger?'))).body;
    expect(check.id).toBe(back.body.checkId);
  });

  it('isn’t asked again where the user wrote the sentence for the posts', async () => {
    const { selectionId } = await t.walked();
    const own = await t.call('POST', `/api/selections/${selectionId}/scope-checks`, { ...asked('Who speaks of the rope?'), postQuestion: 'Is a rope named?' });
    await t.settled();
    t.gate.reset();
    expect((await auto(selectionId, 'Who speaks of the rope?')).body).toEqual({ state: 'known', checkId: own.body.checkId });
    await t.settled();
    expect(t.gate.asks).toEqual([]);
  });

  it('gets one check from two tabs', async () => {
    const { selectionId } = await t.walked();
    const [a, b] = await Promise.all([auto(selectionId, 'Who speaks of the quay?'), auto(selectionId, 'Who speaks of the quay?')]);
    expect(a.body.checkId).toBe(b.body.checkId);
    await t.settled();
  });
});

describe('switched off', () => {
  it('for the app: not a single request, and the button still works', async () => {
    const { selectionId } = await t.walked();
    expect((await t.call('POST', '/api/scope-check/settings', { automatic: false })).body).toEqual({ automatic: false, automaticDigest: true, source: 'app' });
    expect((await auto(selectionId, 'Who?')).body).toEqual({ state: 'off', checkId: null });
    await t.settled();
    expect(t.gate.asks).toEqual([]);
    expect((await t.call('POST', `/api/selections/${selectionId}/scope-checks`, asked('Who?'))).status).toBe(202);
    await t.settled();
    expect((await t.call('POST', '/api/scope-check/settings', { automatic: null })).body).toEqual({ automatic: true, automaticDigest: true, source: 'yaml' });
  });

  it('for a project: not a single request', async () => {
    const { selectionId, projectId } = await t.walked();
    const project = (await t.call('GET', `/api/projects/${projectId}`)).body.project;
    const patched = await t.call('PATCH', `/api/projects/${projectId}`, { settings: { ...project.settings, scopeCheck: { automatic: false } } });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    expect((await auto(selectionId, 'Who?')).body).toEqual({ state: 'off', checkId: null });
    await t.settled();
    expect(t.gate.asks).toEqual([]);
  });
});

describe('what the form is told about the check', () => {
  const told = async (selectionId: string) => (await t.call('GET', `/api/selections/${selectionId}/scope-check-switch`)).body;

  it('says that it starts by itself, or that it is switched off', async () => {
    const { selectionId } = await t.walked();
    expect(await told(selectionId)).toEqual({ automatic: true, jevOff: false, limitUsd: 0.03, skipped: null });
    const off = await t.walked({}, { scopeCheck: { automatic: false } });
    expect(await told(off.selectionId)).toMatchObject({ automatic: false });
    const { getConfig } = await import('../../src/server/config.js');
    getConfig().jev.enabled = false;
    try {
      expect(await told(selectionId)).toMatchObject({ jevOff: true });
    } finally {
      getConfig().jev.enabled = true;
    }
    const { getDb } = await import('../../src/server/sqlite.js');
    getDb().prepare("UPDATE selections SET status = 'being_made' WHERE id = ?").run(off.selectionId);
    expect(await told(off.selectionId)).toMatchObject({ skipped: expect.stringContaining('being made') });
  });
});

describe('a project’s own values', () => {
  let project = '';
  beforeAll(async () => {
    project = (await t.walked()).projectId;
  });

  it('are kept with the check: the borders, the sizes of the samples and the words that always count', async () => {
    const own = { fitsShare: 0.99, mayMissShare: 0.3, tooLittle: 5, selected: 10, leftOut: 12, words: ['lantern'] };
    const { selectionId } = await t.walked({}, { scopeCheck: own });
    const res = await auto(selectionId, 'Who?');
    await t.settled();
    const view = await checkView(res.body.checkId!);
    expect(view.limits).toEqual({ fitsShare: 0.99, mayMissShare: 0.3, tooLittle: 5 });
    expect(view.measurement.selected.asked).toBe(10);
    expect(view.measurement.leftOut.asked).toBe(12);
    expect(view.search.words.map((w: { word: string }) => w.word)).toEqual(expect.arrayContaining(['lantern', 'harbour']));
  });

  it.each([
    [{ fitsShare: 0.4 }, '“Fits from” has to be above “May miss from”.'],
    [{ fitsShare: 0.6, mayMissShare: 0.6 }, '“Fits from” has to be above “May miss from”.'],
    // What a page sends for a field with text in it.
    [{ mayMissShare: null }, '“May miss from” is a share from 0 to 1.'],
    [{ tooLittle: null }, '“Too little under” is a whole number.'],
    [{ selected: 0 }, 'The sample of selected posts is a whole number between 1 and 100,000.'],
    [{ leftOut: 200_000 }, 'The sample of left-out posts is a whole number between 1 and 100,000.'],
    [{ limitUsd: 0 }, 'The most one check costs is above 0 and at most 1 USD.'],
    [{ limitUsd: 50 }, 'The most one check costs is above 0 and at most 1 USD.'],
    [{ words: Array(200).fill('pier') }, /At most \d+ search words\./],
  ])('refuses %j in words of the page', async (scopeCheck, why) => {
    const { settings, ...rest } = t.db.getProject(project)!;
    const res = await t.call('PATCH', `/api/projects/${project}`, { settings: { ...settings, scopeCheck } });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(why);
    expect(t.db.getProject(project)).toEqual({ settings, ...rest });
  });

  it('take words with signs of a regular expression as they are', async () => {
    const { selectionId } = await t.walked({}, { scopeCheck: { words: ['wall (north', 'har.our', '[match]'] } });
    const res = await auto(selectionId, 'Who?');
    await t.settled();
    const { words } = (await checkView(res.body.checkId!)).search;
    expect(words.map((w: { word: string; selected: number }) => [w.word, w.selected > 0]).slice(0, 2)).toEqual([['wall (north', false], ['har.our', false]]);
  });
});

describe('a project’s own words', () => {
  it('are searched where the model gives none, and the check says so', async () => {
    const { selectionId } = await t.walked({}, { scopeCheck: { words: ['harbour'] } });
    const llm = await import('../../src/server/llm.js');
    vi.mocked(llm.chat).mockRejectedValueOnce(new llm.LlmError('refused on purpose', 400));
    const { checkId } = (await auto(selectionId, 'Who speaks of the storm?')).body;
    await t.settled();
    const { search } = await checkView(checkId!);
    expect(search.words.map((w: { word: string }) => w.word)).toEqual(['harbour']);
    expect(search.note).toContain('so only the project’s own words were searched');
  });
});

describe('a project’s second model and limit', () => {
  it('are what its checks read with and stop at', async () => {
    const { selectionId } = await t.walked({}, { scopeCheck: { readerModel: 'test/reader', limitUsd: 0.01 } });
    await t.call('POST', `/api/selections/${selectionId}/scope-checks/auto`, { question: 'Who speaks of the wall?', columns: [] });
    await t.settled();
    const { check } = (await t.call('POST', `/api/selections/${selectionId}/scope-checks/find`, { question: 'Who speaks of the wall?', columns: [] })).body;
    expect(check.reading.model).toBe('test/reader');
    expect((await t.call('GET', `/api/selections/${selectionId}/scope-check-switch`)).body.limitUsd).toBe(0.01);
  });

  it('stops reading at the project’s limit, not the app’s', async () => {
    const { selectionId } = await t.walked({}, { scopeCheck: { limitUsd: 0.000001 } });
    await t.call('POST', `/api/selections/${selectionId}/scope-checks/auto`, { question: 'Who speaks of the pier?', columns: [] });
    await t.settled();
    // Not even search words, which are asked for before Jev.
    expect(t.gate.asks).toEqual([]);
  });
});

describe('a refusal that every further request would get', () => {
  it.each([401, 402])('ends the check at its first request to Jev (status %i)', async (status) => {
    const { selectionId } = await t.walked({ kept: 100, matching: 50, dropped: 200, missed: 3 });
    t.gate.reset();
    t.gate.jevStatus = status;
    const res = await t.call('POST', `/api/selections/${selectionId}/scope-checks/auto`, { ...asked('Who?'), words: ['harbour'] });
    await t.settled();
    expect(t.gate.asks.map((a) => a.kind)).toEqual(['jev']);
    expect(await checkView(res.body.checkId)).toMatchObject({ status: 'failed', costUsd: 0 });
  });
});

describe('a selection that a running check keeps from being deleted', () => {
  const refused = async (path: string, question: string) => {
    const { selectionId } = await t.walked();
    const release = t.gate.hold();
    await t.call('POST', `/api/selections/${selectionId}/${path}`, { question, columns: [] });
    const { token } = (await t.call('GET', `/api/selections/${selectionId}/deletion`)).body;
    const res = await t.call('DELETE', `/api/selections/${selectionId}`, { token });
    release();
    await t.settled();
    expect(res.status).toBe(409);
    return res.body.error;
  };

  it('says so where that check started by itself, how long it takes and how to end it', async () => {
    expect(await refused('scope-checks/auto', 'Who speaks of the wall?')).toBe(
      'A scope check that started by itself is using it. It ends in about a minute: wait for it, or open the job and cancel it, and delete then.',
    );
    expect(await refused('scope-checks', 'Who speaks of the pier?')).toBe('A scope check is using it. Wait until it is done, or cancel it, and delete then.');
  });
});

describe('a check that asked every left-out post', () => {
  it('says one number of them, not what the second model says beside what Jev says of those it didn’t read', async () => {
    // Jev says “yes” to all left-out posts, and the second model “no” to all of them that it reads.
    const { selectionId } = await t.walked({ kept: 70, matching: 66, dropped: 150, missed: 150 });
    t.gate.readerSays = (text) => !text.includes('[rel=0.05]');
    const { checkId } = (await auto(selectionId, 'What is said about the wall?')).body;
    await t.settled();
    const { measurement: m } = await checkView(checkId!);
    expect(m.leftOut.asked).toBe(m.leftOut.posts);
    expect(m.leftOut.known).toBeGreaterThan(100);
    // Nothing is known that the sample didn’t hold, so it can’t have been wrong about it.
    expect(m.leftOut.missed).toBeUndefined();
    expect(rareSentence(m)).toBeNull();
    expect(numbersSentence(m)).not.toContain('The models say');
    // The numbers beside the result don’t rule it out.
    expect(m.selected.high / (m.selected.high + m.leftOut.low)).toBeGreaterThanOrEqual(m.share.high - 0.01);
  });
});
