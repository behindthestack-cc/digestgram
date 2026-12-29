import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommentPage, CommentSetView } from '../../src/shared/comments.js';
import type { QuestionDraft } from '../../src/shared/commentQuestions.js';
import { commentsApp } from '../helpers/commentsApp.js';
import { answerPlaces, seedSelection, type SeedPost } from '../helpers/commentedSelection.js';
import { fakeGateway, KEY } from '../helpers/fakeGateway.js';
import { appOf } from '../helpers/appOf.js';

/** The user's own questions about comments: asked, stored, counted and filtered like stance and hostility (#122). */

let t: Awaited<ReturnType<typeof commentsApp>>;
const gateway = fakeGateway();
beforeAll(async () => {
  t = await commentsApp(async () => {
    const { registerProjects } = await import('../../src/server/api/projects.js');
    const { registerRuns } = await import('../../src/server/api/runs.js');
    const { registerDeletion } = await import('../../src/server/api/deletion.js');
    const { registerComments } = await import('../../src/server/comments/routes.js');
    const { registerCommentJudging } = await import('../../src/server/comments/judgeRoutes.js');
    return appOf(registerProjects, registerRuns, registerDeletion, registerComments, registerCommentJudging);
  });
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
    // The app's two questions in one request, those of the user in another.
    expect(gateway.asked.map((r) => Object.keys(r.questions).length)).toEqual([8, 8]);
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

  it('leaves only the questions of a failed request without an answer, and counts comments and not requests', async () => {
    const s = await selection([post(['one', 'two'])]);
    gateway.fail = (_n, request) => (request.body.includes('own0_c0') ? 400 : null);
    const { run, set, setId } = await t.fetchComments(s.selectionId, { questions: [violence] });
    expect(run.stats.judging).toEqual({ comments: 2, done: 2, without: 2 });
    expect(set.posts[0]!.reaction).toMatchObject({ judged: 2, without: 0, open: 0 });
    expect(set.posts[0]!.own[0]).toMatchObject({ answered: 0, without: 2 });

    gateway.reset();
    expect((await t.json('GET', `/api/comments/${setId}/judgement`)).body).toMatchObject({ comments: 2, requests: 1 });
    await t.ended((await t.json('POST', `/api/comments/${setId}/judgement`)).body.runId);
    expect(questionsSent()).toEqual(['own0_c0', 'own0_c1']);
  });

  it('counts a comment that stands in two requests once', async () => {
    const s = await selection([post(['one', 'two'])]);
    const before = (await t.json('POST', `/api/selections/${s.selectionId}/comments/cost`, { questions: [violence] })).body;
    expect(before).toMatchObject({ comments: 2, requests: 2 });
    delete process.env.OPENROUTER_API_KEY;
    const { setId } = await t.fetchComments(s.selectionId, { questions: [violence] });
    process.env.OPENROUTER_API_KEY = KEY;
    expect((await t.json('GET', `/api/comments/${setId}/judgement`)).body).toMatchObject({ comments: 2, requests: 2 });
    const run = await t.ended((await t.json('POST', `/api/comments/${setId}/judgement`)).body.runId);
    expect(run.stats.judging).toEqual({ comments: 2, done: 2, without: 0 });
  });

  it('counts a yes from the limit of the set on, exactly there too', async () => {
    const s = await selection([post(['a', 'b', 'c', 'd'])]);
    const said = [0.5, 0.4999, 0.7, 0];
    gateway.answer = (answers) => ({ ...answers, ...Object.fromEntries(said.map((noul, i) => [`own0_c${i}`, { type: 'noul', noul }])) });
    const { setId, set } = await t.fetchComments(s.selectionId, { questions: [violence] });
    expect(set.posts[0]!.own[0]).toMatchObject({ answered: 4, counts: { yes: 2, no: 2 } });
    const d = new DatabaseSync(path.join(t.tmp, 'db.sqlite'));
    d.prepare("UPDATE comment_sets SET settings = json_set(settings, '$.yesFrom', 0.6) WHERE id = ?").run(setId);
    d.close();
    const later = await setOf(setId);
    expect(later.posts[0]!.own[0]!.counts).toEqual({ yes: 1, no: 3 });
    const yes = await commentsOf(setId, later.posts[0]!.postId, `?show=q:${later.questions[0]!.id}:yes`);
    expect(yes.map((c) => [c.text, c.own[0]!.answer])).toEqual([['c', 'yes']]);
  });

  it('takes options that are called like the app’s own values, and answers no address but the ones it gave', async () => {
    const s = await selection([post(['[none] a', '[__proto__] b', '[constructor] c', 'd'])]);
    const odd: QuestionDraft = { kind: 'choice', words: 'own0 c3 "stance"', options: ['none', 'yes', '__proto__', 'constructor'] };
    const { setId, set } = await t.fetchComments(s.selectionId, { questions: [odd] });
    const { id, options } = set.questions[0]!;
    expect(options).toEqual(odd.options);
    expect(set.posts[0]!.own[0]!.counts).toEqual({ o0: 1, o1: 0, o2: 1, o3: 1, none: 1 });
    const show = (by: string) => t.json('GET', `/api/comments/${setId}/posts/${set.posts[0]!.postId}?show=${encodeURIComponent(by)}`);
    expect((await show(`q:${id}:none`)).body.comments.map((c: { text: string }) => c.text)).toEqual(['d']);
    for (const by of ['yes', '__proto__', 'constructor', 'o4', 'O1', '', 'o1:', 'without:x']) expect((await show(`q:${id}:${by}`)).status, by).toBe(400);
  });

  it('goes with its set, and what is remembered stays with the project and goes with it', async () => {
    const [one, other] = [await selection([post(['one'])]), await selection([post(['two'])])];
    const { setId } = await t.fetchComments(one.selectionId, { questions: [violence] });
    const remembered = async (selectionId: string) => (await t.json('GET', `/api/selections/${selectionId}/comments`)).body.questions;
    expect(await remembered(other.selectionId)).toEqual([]);
    const rows = () => sql((d) => d.prepare('SELECT count(*) AS n FROM comment_questions WHERE set_id = ?').get(setId)!.n);
    expect(rows()).toBe(1);
    const remove = async (url: string) => {
      const { token } = (await t.json('GET', `${url}/deletion`)).body;
      expect((await t.json('DELETE', url, { token })).status).toBe(200);
    };
    await remove(`/api/comments/${setId}`);
    expect(rows()).toBe(0);
    expect(await remembered(one.selectionId)).toEqual([violence]);
    const again = await t.fetchComments(one.selectionId, { questions: [blamed] });
    await remove(`/api/projects/${one.projectId}`);
    expect(sql((d) => d.prepare('SELECT count(*) AS n FROM comment_questions WHERE set_id = ?').get(again.setId)!.n)).toBe(0);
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

  it.each([
    ['one short question', [violence]],
    ['ten of both kinds, in Persian too', Array.from({ length: 10 }, (_, i) => (i % 2 ? { ...blamed, words: `${blamed.words} ${i}` } : { ...violence, words: `Question ${i}?` }))],
  ])('says before the fetch about what the requests then take, with %s and answered comments sent along', async (_, questions) => {
    const words = 'I took it for years and nobody ever asked us what we need, so let us see. ';
    const comments = Array.from({ length: 300 }, (_, i) => person(words.repeat(1 + (i % 2))));
    const s = await selection([{ msgId: 1, comments: 300, thread: { size: 300, comments: comments as never } }]);
    answerPlaces(t.fake, `quay${s.n}`, 1, comments, comments.flatMap((_, i): [number, number][] => (i % 5 ? [[i, Math.floor(i / 2)]] : [])));
    const before = (await t.json('POST', `/api/selections/${s.selectionId}/comments/cost`, { questions })).body;
    expect(before.costUsd).toBeGreaterThan((await t.json('POST', `/api/selections/${s.selectionId}/comments/cost`, {})).body.costUsd);
    delete process.env.OPENROUTER_API_KEY;
    const { setId } = await t.fetchComments(s.selectionId, { questions });
    process.env.OPENROUTER_API_KEY = KEY;
    const real = (await t.json('GET', `/api/comments/${setId}/judgement`)).body;
    expect(real.comments).toBe(before.comments);
    expect(before.costUsd / real.costUsd).toBeGreaterThan(0.8);
    expect(before.costUsd / real.costUsd).toBeLessThan(1.25);
  });

  it('asks none of a comment that is only sent along, neither at once nor later', async () => {
    const comments = [person('[yes] first'), person('second'), { ...person('[yes] third'), reactions: [9] }];
    const s = await selection([{ msgId: 1, comments: 3, thread: { size: 3, comments: comments as never } }]);
    answerPlaces(t.fake, `quay${s.n}`, 1, comments, [[2, 0]]);
    const { setId } = await t.fetchComments(s.selectionId, { choose: 'most', perPost: 1, questions: [violence] });
    await t.ended((await t.json('POST', `/api/comments/${setId}/questions`, blamed)).body.runId);
    expect(gateway.asked.map((r) => r.state.context?.map((c) => c.text))).toEqual([['[yes] first'], ['[yes] first'], ['[yes] first']]);
    expect(questionsSent()).toEqual(['stance_c0', 'hostile_c0', 'own0_c0', 'own1_c0']);
    const { posts, questions } = await setOf(setId);
    expect(posts[0]!.own).toMatchObject([{ answered: 1, without: 0, open: 0, counts: { yes: 1, no: 0 } }, { answered: 1, without: 0, open: 0 }]);
    expect(posts[0]!.waiting).toBe(0);
    expect((await commentsOf(setId, posts[0]!.postId, `?show=q:${questions[0]!.id}:yes`)).map((c) => c.text)).toEqual(['[yes] third']);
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

  it('stays, says that it has no answer, and is asked again on its own, when every request fails', async () => {
    const s = await selection([post(TEXTS)]);
    const { setId, set: before } = await t.fetchComments(s.selectionId);
    gateway.fail = () => 400;
    const failed = await t.json('POST', `/api/comments/${setId}/questions`, violence);
    expect((await t.ended(failed.body.runId)).status).toBe('failed');
    let set = await setOf(setId);
    expect(set.questions.map((q) => q.words)).toEqual([violence.words]);
    expect(set.posts[0]).toMatchObject({ waiting: 4, own: [{ answered: 0, without: 4, open: 0 }], reaction: before.posts[0]!.reaction });
    expect(set.judgedBy).toMatchObject({ status: 'failed', error: expect.stringContaining('ask again') });

    gateway.reset();
    expect((await t.json('GET', `/api/comments/${setId}/judgement`)).body).toMatchObject({ comments: 4, requests: 1 });
    await t.ended((await t.json('POST', `/api/comments/${setId}/judgement`)).body.runId);
    expect(questionsSent()).toEqual(['own0_c0', 'own0_c1', 'own0_c2', 'own0_c3']);
    set = await setOf(setId);
    expect(set.posts[0]).toMatchObject({ waiting: 0, own: [{ answered: 4, without: 0, open: 0 }] });
  });

  it('keeps what was answered before a cancel, and is asked about the rest only', async () => {
    const s = await selection(Array.from({ length: 12 }, (_, i) => post([`[yes] ${i}`], i + 1)));
    const { setId } = await t.fetchComments(s.selectionId);
    gateway.reset();
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    gateway.before = () => held;
    const { runId } = (await t.json('POST', `/api/comments/${setId}/questions`, violence)).body;
    await vi.waitFor(() => expect(gateway.asked.length).toBeGreaterThan(0));
    await t.json('POST', `/api/runs/${runId}/cancel`);
    release();
    expect((await t.ended(runId)).status).toBe('cancelled');
    const answered = gateway.asked.length;
    expect(answered).toBeLessThan(12);
    const own = (await setOf(setId)).posts.map((p) => p.own[0]!);
    expect(own.filter((o) => o.answered === 1)).toHaveLength(answered);
    expect(own.filter((o) => o.open === 1)).toHaveLength(12 - answered);

    gateway.reset();
    await t.ended((await t.json('POST', `/api/comments/${setId}/judgement`)).body.runId);
    expect(questionsSent()).toEqual(Array.from({ length: 12 - answered }, () => 'own0_c0'));
  });

  it('is asked by one run at a time', async () => {
    const s = await selection([post(['one'])]);
    const { setId } = await t.fetchComments(s.selectionId);
    const both = await Promise.all([violence, blamed].map((q) => t.json('POST', `/api/comments/${setId}/questions`, q)));
    expect(both.map((r) => r.status).sort()).toEqual([202, 400]);
    await t.ended(both.find((r) => r.status === 202)!.body.runId);
    expect((await setOf(setId)).questions).toHaveLength(1);
  });

  it('is not stored when its run can’t be', async () => {
    const s = await selection([post(['one'])]);
    const { setId } = await t.fetchComments(s.selectionId);
    const d = new DatabaseSync(path.join(t.tmp, 'db.sqlite'));
    d.exec("CREATE TRIGGER no_run BEFORE INSERT ON runs BEGIN SELECT RAISE(ABORT, 'no room'); END");
    expect((await t.json('POST', `/api/comments/${setId}/questions`, violence)).status).toBe(500);
    d.exec('DROP TRIGGER no_run');
    d.close();
    expect((await setOf(setId)).questions).toEqual([]);
    expect((await t.json('GET', `/api/selections/${s.selectionId}/comments`)).body.questions).toEqual([]);
  });

  it('is refused with words about itself, not about a number it doesn’t have', async () => {
    const s = await selection([post(['one'])]);
    const { setId } = await t.fetchComments(s.selectionId, { questions: [violence] });
    const refused = await t.json('POST', `/api/comments/${setId}/questions`, { kind: 'choice', words: 'Who?', options: ['a'] });
    expect(refused).toMatchObject({ status: 400, body: { error: 'The question needs at least 2 different options. Add one, or make it a yes/no question.' } });
  });

  it('is refused when the set has no comment that Jev can be asked about, and nothing is stored', async () => {
    const s = await selection([post([''])]);
    const { setId } = await t.fetchComments(s.selectionId);
    expect(await t.json('POST', `/api/comments/${setId}/questions`, violence)).toMatchObject({ status: 400, body: { error: 'This set has no comment that Jev can be asked about.' } });
    expect((await setOf(setId)).questions).toEqual([]);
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
