import { describe, expect, it } from 'vitest';
import { setWorld } from '../fixtures/bubble.js';
import { asks, broken, call, db, madeOf, PIER, post, refresh, seen, walked, world } from '../helpers/refreshApp.js';
import type { AnalysisView } from '../../src/shared/questions.js';
import { appOf, noCheck } from '../helpers/appOf.js';

asks(async () => {
  const { registerProjects } = await import('../../src/server/api/projects.js');
  const { registerStartRun } = await import('../../src/server/api/startRun.js');
  const { registerQuestions } = await import('../../src/server/questions/routes.js');
  const { registerMissingParts } = await import('../../src/server/questions/missingRoutes.js');
  const { registerQuestionForm } = await import('../../src/server/questions/formRoutes.js');
  const { registerTrials } = await import('../../src/server/questions/trialRoutes.js');
  const { registerMerge } = await import('../../src/server/combine/routes.js');
  const { registerRefresh } = await import('../../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerQuestions(noCheck), registerMissingParts, registerQuestionForm, registerTrials, registerMerge, registerRefresh);
});

/**
 * The rows of postsRead.oracle.test.ts that need a merged collection and a refresh: posts with
 * origins (#162), shown to the models or hidden from them, and posts whose findings a refresh takes
 * over (#161). The expected posts are a count of the stored rows.
 */

const OTHER = 'The fish market moves to the eastern pier next week, the harbour master said on Tuesday.';
const LAST = 'A new ferry line links the two banks of the river from Sunday, the town office announced.';
const NAMES = ['spring', 'summer'];
/** Only the second part has these two. */
const LATE = [OTHER, LAST];
const QUESTION = { question: 'What is said about the harbour?', columns: [] };

const ended = async (runId: string) => {
  while (db.getRun(runId)!.status === 'running') await new Promise((r) => setTimeout(r, 5));
  return db.getRun(runId)!;
};
const done = async (res: { status: number; body: { runId: string } }) => {
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return ended(res.body.runId);
};

/** Two walks merged. A later walk of the first part finds the late posts too, so their origins change with a refresh. */
async function merged() {
  setWorld(world());
  const one = await walked();
  const next = world();
  next.posts.beta = [post(PIER), ...LATE.map(post)];
  setWorld(next);
  const two = await walked(one.projectId);
  const { collectionId } = await done(
    await call<{ runId: string }>('POST', `/api/projects/${one.projectId}/merge`, { collections: [one, two].map((w, i) => ({ id: w.collectionId, name: NAMES[i] })) }),
  );
  const { selectionId } = await done(await call<{ runId: string }>('POST', `/api/collections/${collectionId}/selections`, {}));
  return { collectionId: collectionId!, selectionId: selectionId! };
}

/** The texts of the posts the selection kept, by channel and date as readers get them. */
const stored = (selectionId: string): string[] =>
  (
    db
      .getDb()
      .prepare(
        `SELECT p.text FROM selections s JOIN collection_posts p ON p.collection_id = s.collection_id
         JOIN selection_posts v ON v.selection_id = s.id AND v.post_id = p.id
         WHERE s.id = ? AND v.prefilter = 'keep' AND json_extract(v.jev_json, '$.keep') = 1
         ORDER BY p.channel_tg_id, p.date, p.msg_id`,
      )
      .all(selectionId) as { text: string }[]
  ).map((r) => r.text);

const view = async (id: string) => (await call<{ analysis: AnalysisView }>('GET', `/api/analyses/${id}`)).body.analysis;
const sentSince = () => seen.readers.splice(0).flat();
/** The readers answer only for this post; every other part fails. */
const readsOnly = (text: string | null) => {
  broken.during = text === null ? null : (what) => {
    if (what === 'reader' && !seen.readers.at(-1)!.includes(text)) throw new Error('the reader broke on purpose');
  };
};

async function start(selectionId: string, more: object) {
  const res = await call<{ runId: string; analysisId: string }>('POST', `/api/selections/${selectionId}/analyses`, { ...QUESTION, ...more });
  await done(res);
  return res.body.analysisId;
}

async function missing(id: string) {
  const res = await call<{ runId: string }>('POST', `/api/analyses/${id}/missing-parts`, {});
  expect((await done(res)).status, JSON.stringify(res.body)).toBe('done');
}

const rebuilt = async (id: string) =>
  (await import('../../src/server/questions/rebuild.js')).rebuildRequests(id).flatMap((r) => (JSON.parse(r.user) as { posts: { text: string }[] }).posts.map((p) => p.text));

async function priceAndTrial(selectionId: string, more: object, expected: string[]) {
  const priced = await call<{ estimate: { posts: number } }>('POST', `/api/selections/${selectionId}/question-estimate`, { ...QUESTION, draw: 1, ...more });
  expect(priced.body.estimate.posts).toBe(expected.length);
  seen.readers = [];
  const tried = await call<{ runId: string; trialId: string }>('POST', `/api/selections/${selectionId}/trials`, { ...QUESTION, draw: 1, ...more });
  await done(tried);
  expect(sentSince()).toEqual(expected);
  const { body } = await call<{ trial: object }>('GET', `/api/trials/${tried.body.trialId}`);
  expect(body.trial).toMatchObject({ posts: expected.length, selectionPosts: expected.length });
}

describe('the posts a question reads, of a merged collection', () => {
  it.each([
    ['origins shown', {}],
    ['origins hidden', { hideOrigin: true }],
  ])('are those the stored rows give, %s', async (_, hidden) => {
    const { selectionId } = await merged();
    const expected = stored(selectionId);
    expect(expected).toHaveLength(5);
    await priceAndTrial(selectionId, hidden, expected);

    readsOnly(OTHER);
    const id = await start(selectionId, { ...hidden, partChars: 1 });
    expect([...new Set(sentSince())]).toEqual(expected);
    // Counted for each origin: the late posts are of the second only.
    const of = (texts: string[]) => [texts.filter((t) => !LATE.includes(t)).length, texts.length];
    const page = await view(id);
    expect(page).toMatchObject({ status: 'incomplete', posts: 5, postsRead: 1 });
    expect(page.origins!.asked.map((a) => a.posts)).toEqual(of(expected));
    expect(page.origins!.read).toEqual(of([OTHER]));

    readsOnly(null);
    await missing(id);
    expect(sentSince()).toEqual(expected.filter((t) => t !== OTHER));
    expect(await view(id)).toMatchObject({ status: 'finished', posts: 5, postsRead: 5 });
    expect(await rebuilt(id)).toEqual(expected);
  });

  it('are all of them, and only those not taken over go to the readers', async () => {
    const m = await merged();
    await start(m.selectionId, { partChars: 1 });
    seen.readers = [];
    broken.during = (what) => {
      if (what === 'reader') throw new Error('the reader broke on purpose');
    };
    const made = await refresh(m.collectionId);
    const id = madeOf(made, 'analysis');
    const { selectionId } = await view(id);
    expect(selectionId).not.toBe(m.selectionId);
    const expected = stored(selectionId);
    const unread = expected.filter((t) => LATE.includes(t));
    expect([expected.length, unread.length]).toEqual([5, 2]);
    expect([...new Set(sentSince())]).toEqual(unread);
    const page = await view(id);
    expect(page).toMatchObject({ status: 'incomplete', posts: 5, postsRead: 3, takenOver: [{ posts: 3 }] });
    expect(page.origins!.read).toEqual([3, 3]);

    broken.during = null;
    await missing(id);
    expect(sentSince()).toEqual(unread);
    expect(await view(id)).toMatchObject({ status: 'finished', posts: 5, postsRead: 5 });
    const { body } = await call<{ findings: { quote: string }[] }>('GET', `/api/analyses/${id}/findings`);
    // One finding of every post, taken over or read, quoting its start.
    expect(body.findings).toHaveLength(5);
    expect(expected.filter((t) => body.findings.some((f) => t.startsWith(f.quote)))).toEqual(expected);
    expect(await rebuilt(id)).toEqual(unread);

    await priceAndTrial(selectionId, {}, expected);
  });
});
