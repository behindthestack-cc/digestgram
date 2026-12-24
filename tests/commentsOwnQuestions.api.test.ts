import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommentPage, CommentSetView } from '../src/shared/comments.js';
import type { QuestionDraft } from '../src/shared/commentQuestions.js';
import { commentsApp } from './helpers/commentsApp.js';
import { seedSelection, type SeedPost } from './helpers/commentedSelection.js';
import { fakeGateway, KEY } from './helpers/fakeGateway.js';

/** The user's own questions about comments: asked, stored, counted and filtered like stance and hostility (#122). */

let t: Awaited<ReturnType<typeof commentsApp>>;
const gateway = fakeGateway();
beforeAll(async () => {
  t = await commentsApp();
  gateway.install();
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await t.close();
});
beforeEach(() => {
  gateway.reset();
  process.env.OPENROUTER_API_KEY = KEY;
});

const violence: QuestionDraft = { kind: 'yesno', words: 'calls for violence', options: [] };
const blamed: QuestionDraft = { kind: 'choice', words: 'کیست مقصر؟', options: ['city', 'port', 'ferry', 'weather'] };

let next = 0;
async function selection(posts: SeedPost[]) {
  const n = ++next;
  return { n, ...(await seedSelection(t.fake, [{ username: `quay${n}`, tgId: `${2000 + n}`, posts }])) };
}
const person = (text: string) => ({ sender: 'person' as const, who: 1, text, replyTo: null });
const thread = (texts: string[]) => ({ size: texts.length, comments: texts.map(person) as never });
const post = (texts: string[], msgId = 1): SeedPost => ({ msgId, comments: texts.length, thread: thread(texts) });
const setOf = async (id: string) => (await t.json<{ set: CommentSetView }>('GET', `/api/comments/${id}`)).body.set;
const commentsOf = async (setId: string, postId: number, query = '') =>
  (await t.json<CommentPage>('GET', `/api/comments/${setId}/posts/${postId}${query}`)).body.comments;
const questionsSent = () => gateway.asked.flatMap((r) => Object.keys(r.questions));
const sql = <T>(query: (d: DatabaseSync) => T) => {
  const d = new DatabaseSync(path.join(t.tmp, 'db.sqlite'), { readOnly: true });
  try {
    return query(d);
  } finally {
    d.close();
  }
};

const TEXTS = ['[yes] [city] burn it', '[port] no', 'quiet one', '[yes] [ferry] go'];

describe('a fetch with questions of the user', () => {
  it('asks them with stance and hostility, stores the answers and gives the numbers of each post', async () => {
    const s = await selection([post(TEXTS)]);
    const { setId, set } = await t.fetchComments(s.selectionId, { questions: [violence, blamed] });
    expect(gateway.asked).toHaveLength(1);
    expect(questionsSent()).toHaveLength(16);
    const [first, second] = set.questions;
    expect(first).toMatchObject({ kind: 'yesno', words: 'calls for violence' });
    expect(second).toMatchObject({ kind: 'choice', words: 'کیست مقصر؟', values: [{ key: 'o0', words: 'city' }, { key: 'o1' }, { key: 'o2' }, { key: 'o3' }, { key: 'none', words: 'None of these' }] });
    expect(set.settings.yesFrom).toBe(0.5);
    expect(set.posts[0]!.own).toEqual([
      { id: first!.id, answered: 4, without: 0, open: 0, counts: { yes: 2, no: 2 } },
      { id: second!.id, answered: 4, without: 0, open: 0, counts: { o0: 1, o1: 1, o2: 1, o3: 0, none: 1 } },
    ]);
    expect(set.posts[0]!.waiting).toBe(0);
    expect(set.posts[0]!.reaction).toMatchObject({ judged: 4, without: 0 });
    expect(sql((d) => d.prepare('SELECT count(*) AS n FROM comment_answers WHERE set_id = ?').get(setId)!.n)).toBe(16);
    const id = s.postId(`quay${s.n}/1`);
    const shown = async (by: string) => (await commentsOf(setId, id, `?show=${by}`)).map((c) => c.text);
    expect(await shown(`q:${first!.id}:yes`)).toEqual([TEXTS[3], TEXTS[0]]);
    expect(await shown(`q:${second!.id}:none`)).toEqual([TEXTS[2]]);
    expect(await shown(`q:${second!.id}:o1`)).toEqual([TEXTS[1]]);
    expect((await commentsOf(setId, id))[0]!.own).toEqual([{ id: first!.id, answer: 'yes' }, { id: second!.id, answer: 'o2' }]);
    for (const bad of [`q:${first!.id}:o1`, 'q:cq_nothing:yes', 'q:x']) expect((await t.json('GET', `/api/comments/${setId}/posts/${id}?show=${bad}`)).status).toBe(400);
  });

  it('takes an answer outside the list, and a yes/no without a number, as no answer', async () => {
    const s = await selection([post(['one', 'two'])]);
    gateway.answer = (answers) => ({ ...answers, own0_c0: { type: 'noul' }, own1_c1: { type: 'choice', choice: 'the moon' } });
    const { setId, set, run } = await t.fetchComments(s.selectionId, { questions: [violence, blamed] });
    expect(run.stats.judging).toEqual({ comments: 2, done: 2, without: 2 });
    const [first, second] = set.posts[0]!.own;
    expect(first).toMatchObject({ answered: 1, without: 1, counts: { yes: 0, no: 1 } });
    expect(second).toMatchObject({ answered: 1, without: 1 });
    expect(set.posts[0]!.waiting).toBe(2);
    // The two questions of the app are judged; the standing of a comment is theirs alone.
    expect(set.posts[0]!.reaction).toMatchObject({ judged: 2, without: 0, open: 0 });
    const id = s.postId(`quay${s.n}/1`);
    const shown = await commentsOf(setId, id, `?show=q:${first!.id}:without`);
    expect(shown.map((c) => c.text)).toEqual(['one']);
    expect(shown[0]!.own).toEqual([{ id: first!.id, answer: null }, { id: second!.id, answer: 'none' }]);

    // Asking again asks for each comment only what is missing.
    gateway.reset();
    expect((await t.json('GET', `/api/comments/${setId}/judgement`)).body).toMatchObject({ comments: 2, requests: 1 });
    await t.ended((await t.json('POST', `/api/comments/${setId}/judgement`)).body.runId);
    expect(questionsSent().sort()).toEqual(['own0_c0', 'own1_c1']);
    expect((await setOf(setId)).posts[0]!.waiting).toBe(0);
  });

  it('refuses questions over a limit with words that say what to do, before anything is read', async () => {
    const s = await selection([post(['one'])]);
    const before = t.fake.requests().length;
    const refused = await t.json('POST', `/api/selections/${s.selectionId}/comments`, { questions: [{ kind: 'choice', words: 'Who?', options: ['a'] }] });
    expect(refused).toMatchObject({ status: 400, body: { error: expect.stringContaining('Add one, or make it a yes/no') } });
    expect((await t.json('POST', `/api/selections/${s.selectionId}/comments`, { questions: [{ kind: 'scale', words: 'x' }] })).status).toBe(400);
    expect(t.fake.requests()).toHaveLength(before);
    expect((await t.json('GET', `/api/selections/${s.selectionId}/comments`)).body.sets).toEqual([]);
  });

  it('counts the questions in the cost before the fetch', async () => {
    const s = await selection([post(TEXTS)]);
    const cost = async (questions: QuestionDraft[]) => (await t.json('POST', `/api/selections/${s.selectionId}/comments/cost`, { questions })).body;
    const none = await cost([]);
    const two = await cost([violence, blamed]);
    expect(two.costUsd).toBeGreaterThan(none.costUsd);
  });

  it('is remembered by the project for the next form, and not told with the project', async () => {
    const s = await selection([post(['one'])]);
    const remembered = async () => (await t.json('GET', `/api/selections/${s.selectionId}/comments`)).body.questions;
    expect(await remembered()).toEqual([]);
    await t.fetchComments(s.selectionId, { questions: [violence] });
    expect(await remembered()).toEqual([violence]);
    // A body without the field leaves what is remembered; an empty list empties it.
    await t.fetchComments(s.selectionId, {});
    expect(await remembered()).toEqual([violence]);
    await t.fetchComments(s.selectionId, { questions: [] });
    expect(await remembered()).toEqual([]);
    expect(JSON.stringify((await t.json('GET', `/api/projects/${s.projectId}`)).body)).not.toContain('calls for violence');
  });
});

describe('a question added to a finished set', () => {
  it('asks only that one, about every comment that can be judged, and nothing twice', async () => {
    const s = await selection([post(TEXTS), post(['[yes] x', ''], 2)]);
    const { setId } = await t.fetchComments(s.selectionId, { questions: [violence] });
    const before = await setOf(setId);
    const answers = () => sql((d) => d.prepare('SELECT * FROM comment_answers WHERE set_id = ? ORDER BY post_id, msg_id, question').all(setId));
    const stored = answers();

    gateway.reset();
    const cost = await t.json('POST', `/api/comments/${setId}/questions/cost`, blamed);
    expect(cost.body).toMatchObject({ comments: 5, requests: 2, blocked: null });
    expect(cost.body.costUsd).toBeGreaterThan(0);
    expect(gateway.asked).toEqual([]);

    const added = await t.json('POST', `/api/comments/${setId}/questions`, blamed);
    expect(added.status).toBe(202);
    const run = await t.ended(added.body.runId);
    expect(run).toMatchObject({ status: 'done', kind: 'comments', commentSetId: setId, stats: { judging: { comments: 5, done: 5, without: 0 } } });
    expect(questionsSent()).toHaveLength(5);
    expect(questionsSent().every((name) => name.startsWith('own'))).toBe(true);
    const after = await setOf(setId);
    expect(after.questions.map((q) => q.words)).toEqual(['calls for violence', 'کیست مقصر؟']);
    expect(after.questions[0]).toEqual(before.questions[0]);
    expect(after.posts.map((p) => p.reaction)).toEqual(before.posts.map((p) => p.reaction));
    expect(after.posts.map((p) => p.own[0])).toEqual(before.posts.map((p) => p.own[0]));
    expect(after.posts.map((p) => p.own[1]!.answered)).toEqual([4, 1]);
    expect(answers()).toEqual(expect.arrayContaining(stored));
    expect((await t.json('GET', `/api/selections/${s.selectionId}/comments`)).body.questions).toEqual([violence, blamed]);

    gateway.reset();
    const again = await t.json('POST', `/api/comments/${setId}/questions`, { ...blamed, options: ['weather', 'FERRY', 'port', 'city '] });
    expect(again).toMatchObject({ status: 400, body: { error: expect.stringContaining('has this question already') } });
    expect(gateway.asked).toEqual([]);
  });

  it('keeps the limit of ten, and stores nothing when Jev can’t be asked', async () => {
    const s = await selection([post(['one'])]);
    const ten = Array.from({ length: 10 }, (_, i) => ({ kind: 'yesno' as const, words: `Question ${i}?`, options: [] }));
    const { setId } = await t.fetchComments(s.selectionId, { questions: ten });
    expect(await t.json('POST', `/api/comments/${setId}/questions`, violence)).toMatchObject({ status: 400, body: { error: expect.stringContaining('at most 10') } });

    const other = await selection([post(['one'])]);
    const fetched = await t.fetchComments(other.selectionId);
    delete process.env.OPENROUTER_API_KEY;
    expect((await t.json('POST', `/api/comments/${fetched.setId}/questions`, violence)).status).toBe(400);
    expect((await setOf(fetched.setId)).questions).toEqual([]);
    expect((await t.json('POST', '/api/comments/cms_nothing/questions', violence)).status).toBe(404);
  });
});
