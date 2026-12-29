// A person says of a left-out post whether it matters (#167): the result is worked out again at once,
// no model is asked, the answers stay with the check and the method note names them.

import { scopeApp, type ScopeApp } from '../fixtures/scopeApp.js';
import { unzip } from '../helpers/unzip.js';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScopeCheckView } from '../../src/shared/scopeCheck.js';
import { appOf } from '../helpers/appOf.js';

vi.setConfig({ testTimeout: 60_000 });

let t: ScopeApp;
beforeAll(async () => {
  t = await scopeApp(async () => {
    const { registerAnalyses } = await import('../../src/server/analyses/routes.js');
    const { registerScopeChecks } = await import('../../src/server/scopeCheck/routes.js');
    const { registerExport } = await import('../../src/server/export/routes.js');
    const { registerSelections } = await import('../../src/server/selections/routes.js');
    const { registerRefresh } = await import('../../src/server/refresh/routes.js');
    return appOf(registerAnalyses, registerScopeChecks, registerExport, registerSelections, registerRefresh);
  });
});
beforeEach(() => t.gate.reset());

const QUESTION = { question: 'Who speaks about the wall?', columns: [] };

const view = async (checkId: string): Promise<ScopeCheckView> => (await t.call('GET', `/api/scope-checks/${checkId}`)).body.check;
const answer = (checkId: string, postId: number, matters: boolean | null) => t.call<{ check: ScopeCheckView }>('POST', `/api/scope-checks/${checkId}/posts/${postId}/answer`, { matters });

async function checked(selectionId: string, body: object = {}): Promise<string> {
  const res = await t.call<{ checkId: string }>('POST', `/api/selections/${selectionId}/scope-checks`, { ...QUESTION, ...body });
  expect(res.status, res.body.error).toBeLessThan(300);
  await t.settled();
  return res.body.checkId;
}

/** A check whose left-out posts hold six that match. */
async function fresh(): Promise<{ selectionId: string; checkId: string; before: ScopeCheckView }> {
  const { selectionId } = await t.walked({ kept: 70, matching: 30, dropped: 60, missed: 6 });
  const checkId = await checked(selectionId);
  return { selectionId, checkId, before: await view(checkId) };
}

describe('a person’s answers on the left-out posts of a check', () => {
  it('are asked of the posts the second model calls matching, in an order of the check’s own and with no probability', async () => {
    const { before } = await fresh();
    expect(before.toJudge).toHaveLength(6);
    for (const post of before.toJudge!) {
      expect(post.text).toContain('[match]');
      expect(post.matters).toBeNull();
      expect(Object.keys(post).sort()).toEqual(['channel', 'date', 'matters', 'postId', 'text', 'url']);
    }
    // Not the order of the posts.
    const ids = before.toJudge!.map((p) => p.postId);
    expect(ids).not.toEqual([...ids].sort((a, b) => a - b));
  });

  it('change the result at once, ask no model, and taking all of them back gives exactly the result from before', async () => {
    const { checkId, before } = await fresh();
    const { llm } = await import('../fixtures/bubble.js').then((m) => m.loadPipeline());
    const calls = () => vi.mocked(llm.decide).mock.calls.length + vi.mocked(llm.chat).mock.calls.length;
    const made = calls();
    const ids = before.toJudge!.map((p) => p.postId);

    const some = (await answer(checkId, ids[0]!, false)).body.check;
    expect(some.measurement.judged).toBe(1);
    expect(some.measurement.leftOut.matching).toBe(before.measurement.leftOut.matching - 1);
    expect(some.toJudge!.find((p) => p.postId === ids[0])!.matters).toBe(false);
    expect(some.toJudge!.map((p) => p.postId)).toEqual(ids);

    const changed = (await answer(checkId, ids[0]!, true)).body.check;
    expect(changed.measurement.leftOut.matching).toBe(before.measurement.leftOut.matching);
    expect(changed.measurement.leftOut.low).toBeGreaterThanOrEqual(before.measurement.leftOut.low);

    for (const id of ids) await answer(checkId, id, false);
    const none = await view(checkId);
    expect(none.measurement.judged).toBe(6);
    expect(none.measurement.leftOut.matching).toBe(0);
    expect(none.measurement.leftOut.high).toBeLessThan(before.measurement.leftOut.high);
    expect(none.measurement.share!.low).toBeGreaterThanOrEqual(before.measurement.share!.low);

    for (const id of ids) await answer(checkId, id, null);
    const back = await view(checkId);
    expect(back.measurement).toEqual(before.measurement);
    expect(back.toJudge).toEqual(before.toJudge);
    expect(calls()).toBe(made);
  });

  it('are refused for a post that isn’t in the list, and for no answer', async () => {
    const { checkId, before } = await fresh();
    const listed = new Set(before.toJudge!.map((p) => p.postId));
    const other = (await t.call('GET', `/api/scope-checks/${checkId}/posts?match=no`)).body.posts[0].postId as number;
    expect(listed.has(other)).toBe(false);
    expect((await answer(checkId, other, true)).status).toBe(400);
    expect((await answer(checkId, 999_999, true)).status).toBe(400);
    expect((await answer('chk_none', before.toJudge![0]!.postId, true)).status).toBe(404);
    expect((await t.call('POST', `/api/scope-checks/${checkId}/posts/${before.toJudge![0]!.postId}/answer`, {})).status).toBe(400);
    expect((await view(checkId)).measurement).toEqual(before.measurement);
  });

  it('are no part of a refresh, and it says so where there are some (#165)', async () => {
    const { selectionId, checkId, before } = await fresh();
    const collectionId = (await t.call('GET', `/api/selections/${selectionId}`)).body.selection.collection.id;
    const missing = async () => (await t.call('POST', `/api/collections/${collectionId}/refresh/preview`, {})).body.missing as string[];
    expect(await missing()).toEqual([]);
    await answer(checkId, before.toJudge![0]!.postId, false);
    expect(await missing()).toEqual([expect.stringContaining('aren’t taken over')]);
  });

  it('are refused while a check runs', async () => {
    const { selectionId, before } = await fresh();
    const release = t.gate.hold();
    const { checkId } = (await t.call('POST', `/api/selections/${selectionId}/scope-checks`, { ...QUESTION, question: 'Who speaks about the pier?' })).body;
    const early = await answer(checkId, before.toJudge![0]!.postId, true);
    release();
    await t.settled();
    expect(early.status).toBe(400);
    expect((await view(checkId)).measurement.judged).toBeUndefined();
  });

  it('are kept over a restart and go to a later check of the question, but not to one of another question', async () => {
    const { selectionId, checkId, before } = await fresh();
    const [first, second] = before.toJudge!.map((p) => p.postId) as [number, number];
    await answer(checkId, first, true);
    await answer(checkId, second, false);

    const again = await view(await checked(selectionId, { seed: before.seed + 1 }));
    expect(again.id).not.toBe(checkId);
    expect(again.toJudge!.find((p) => p.postId === first)!.matters).toBe(true);
    expect(again.toJudge!.find((p) => p.postId === second)!.matters).toBe(false);
    expect(again.measurement.judged).toBe(2);

    // An answer given on the one is the other’s too.
    await answer(again.id, first, null);
    expect((await view(checkId)).toJudge!.find((p) => p.postId === first)!.matters).toBeNull();

    // With every answer taken back a later check says what it would say without any.
    await answer(again.id, second, null);
    // (Its ranges are those of a second look, so they aren't the first check's.)
    const plain = (await view(again.id)).measurement;
    expect(plain.judged).toBeUndefined();
    expect(plain.leftOut).toMatchObject({ matching: before.measurement.leftOut.matching, known: before.measurement.leftOut.known });
    await answer(again.id, second, false);

    const other = await view(await checked(selectionId, { question: 'Who speaks about the pier?' }));
    expect(other.toJudge!.every((p) => p.matters === null)).toBe(true);
    expect(other.measurement.judged).toBeUndefined();

    // A new process reads the same database.
    vi.resetModules();
    const { registerScopeChecks } = await import('../../src/server/scopeCheck/routes.js');
    const app = appOf(registerScopeChecks);
    const res = await app.inject({ method: 'GET', url: `/api/scope-checks/${checkId}` });
    expect(res.json().check.toJudge.find((p: { postId: number }) => p.postId === second).matters).toBe(false);
    await app.close();
  });

  it('of a digest’s check are named in the note of each digest of the selection', async () => {
    const { selectionId } = await t.walked({ kept: 70, matching: 30, dropped: 60, missed: 20 });
    const digest = async () => {
      const res = await t.call<{ runId: string }>('POST', `/api/selections/${selectionId}/digests`, {});
      await t.settled();
      return t.db.getRun(res.body.runId)!.digestId!;
    };
    const ids = [await digest(), await digest()];
    const linked = (await t.call('GET', `/api/digests/${ids[0]}/scope-check`)).body;
    const checkId = linked.check.id as string;
    const before = await view(checkId);
    expect(before.about).toBe('criteria');
    const note = async (id: string) => unzip((await t.app.inject({ method: 'GET', url: `/api/digests/${id}/export` })).rawPayload)['method.md']!.replaceAll('\\', '');
    expect(await note(ids[0]!)).not.toContain('by hand');

    await answer(checkId, before.toJudge![0]!.postId, true);
    await answer(checkId, before.toJudge![1]!.postId, false);
    for (const id of ids) {
      expect((await t.call('GET', `/api/digests/${id}/scope-check`)).body.check.measurement.judged).toBe(2);
      expect(await note(id)).toContain('2 left-out posts were judged by hand; the numbers follow those answers.');
    }
    await answer(checkId, before.toJudge![0]!.postId, null);
    await answer(checkId, before.toJudge![1]!.postId, null);
    for (const id of ids) expect(await note(id)).not.toContain('by hand');
    expect((await t.call('GET', `/api/digests/${ids[0]}/scope-check`)).body.check.measurement).toEqual(before.measurement);
  });
});

describe('the answers beside what else a check knows', () => {
  it('count where every left-out post is in the sample', async () => {
    const { checkId, before } = await fresh();
    expect(before.measurement.leftOut.asked).toBe(before.measurement.leftOut.posts);
    for (const post of before.toJudge!) await answer(checkId, post.postId, true);
    const after = (await view(checkId)).measurement;
    expect(after.leftOut.matching).toBe(6);
    // One of the six may be a slip; the others stay certain.
    expect(after.leftOut.low).toBeGreaterThanOrEqual(5);
  });

  it('are estimated by the replay of the measurement as by the app, also where every left-out post was asked', async () => {
    const { checkId, before } = await fresh();
    for (const [i, post] of before.toJudge!.entries()) await answer(checkId, post.postId, i % 2 === 0);
    const app = (await view(checkId)).measurement;
    const { checkPosts, checkRecord, drawnBefore } = await import('../../src/server/db/scopeChecks.js');
    const { storedSearch } = await import('../../src/server/scopeCheck/search.js');
    const { measured } = await import('../../scripts/scopeMeasure/replay.js');
    const check = checkRecord(checkId)!;
    const replayed = measured(check.limits, check.groups, check, checkPosts(checkId), storedSearch(check)?.found ?? [], drawnBefore(check)).measurement;
    expect(replayed.leftOut).toEqual(app.leftOut);
    expect(replayed.selected).toEqual(app.selected);
    expect(replayed.share).toEqual(app.share);
    expect(replayed.results).toEqual(app.results);
  });

  it('make the number of posts a digest is told to read, where its check can’t tell', async () => {
    const { selectionId } = await t.walked({ kept: 80, matching: 10, dropped: 80, missed: 10 });
    const res = await t.call<{ runId: string }>('POST', `/api/selections/${selectionId}/digests`, {});
    await t.settled();
    const digestId = t.db.getRun(res.body.runId)!.digestId!;
    const linked = async () => (await t.call('GET', `/api/digests/${digestId}/scope-check`)).body.check;
    const check = await linked();
    const listed = (await view(check.id)).toJudge!;
    expect(check.toRead).toBe(listed.length);
    // One that has an answer was read, whatever the answer is.
    await answer(check.id, listed[0]!.postId, true);
    const stillOpen = (await view(check.id)).measurement.results.length > 2;
    expect((await linked()).toRead).toBe(stillOpen ? listed.length - 1 || undefined : undefined);
    for (const post of listed) await answer(check.id, post.postId, false);
    expect((await linked()).toRead).toBeUndefined();
  });
});

describe('that a larger sample wouldn’t settle a check', () => {
  it('is said no longer where a person’s answers change that', async () => {
    // Every left-out post is in the sample, and the result is open near a border.
    const { selectionId } = await t.walked({ kept: 80, matching: 60, dropped: 160, missed: 20 });
    const checkId = await checked(selectionId, { seed: 5 });
    let check = await view(checkId);
    expect(check).toMatchObject({ moreWontSettle: true, larger: null });
    const said = [];
    for (const { postId } of check.toJudge!) {
      check = (await answer(checkId, postId, false)).body.check;
      if (check.measurement.results.length > 1) said.push(check.moreWontSettle);
    }
    expect(said).toContain(false);
  });
});
