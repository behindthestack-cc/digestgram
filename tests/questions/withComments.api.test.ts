import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { commentsApp } from '../helpers/commentsApp.js';
import { answerPlaces, seedSelection } from '../helpers/commentedSelection.js';
import { fakeGateway } from '../helpers/fakeGateway.js';
import { parseCsv } from '../helpers/parseCsv.js';
import { unzip } from '../helpers/unzip.js';
import type { CommentSpec } from '../helpers/fake-comments-telegram.js';
import { QuestionForm } from '../../src/client/questions/QuestionForm.js';
import type { QuestionFormData } from '../../src/shared/questionForm.js';
import type { AnalysisView, FindingView } from '../../src/shared/questions.js';
import { appOf, noCheck } from '../helpers/appOf.js';
import { MISSING_PARTS_GONE } from '../../src/shared/analysisWords.js';

/** A question asked of posts together with their comments (#125), over the HTTP API with a fake model. */

interface SentComment {
  comment: number;
  by: string;
  context?: true;
  answers?: number | string;
  text: string;
}
interface SentPost {
  post: number;
  text: string;
  read_before?: true;
  comments?: SentComment[];
}
interface Call {
  user: string;
  system: string;
  maxTokens: number;
  posts?: SentPost[];
}

const models = vi.hoisted(() => ({
  calls: [] as unknown[],
  /** What a reader's request is answered with instead; undefined reads as usual. */
  instead: (_call: unknown): 'cut' | 'broken' | 'careless' | undefined => undefined,
}));

/** The reader notes the whole of every post and comment it is asked about. */
const reading = (posts: SentPost[]) => ({
  findings: posts.flatMap((p) => [
    ...(p.read_before ? [] : [{ post: p.post, quote: p.text, translation: 'P', values: {} }]),
    ...(p.comments ?? []).filter((c) => !c.context).map((c) => ({ post: p.post, comment: c.comment, quote: c.text, translation: `Said: ${c.text}`, values: { echo: c.text } })),
  ]),
});

/** A reader that forgets the rules: it notes the post of a further entry and what is there for context, each time in other words. */
const careless = (posts: SentPost[], call: number) => ({
  findings: posts.flatMap((p) => [
    { post: p.post, quote: p.text, translation: `P in request ${call}`, values: {} },
    ...(p.comments ?? []).map((c) => ({ post: p.post, comment: c.comment, quote: c.text, translation: `C in request ${call}`, values: {} })),
  ]),
});

vi.mock('../../src/server/llm.js', async (original) => ({
  ...(await original<object>()),
  listModels: vi.fn(async () => ({ chat: [], decisions: [] })),
  chat: vi.fn(async (request: { model: string; system: string; user: string; maxTokens: number }) => {
    const body = JSON.parse(request.user.split('\n\nYour previous')[0]!) as { posts?: SentPost[]; findings?: unknown[]; sets?: { set: number }[] };
    const call = { ...request, posts: Array.isArray(body.posts) ? body.posts : undefined };
    models.calls.push(call);
    const usage = { inputTokens: 100, outputTokens: 50, costUsd: 0.001 };
    const of = { model: request.model, usage };
    if (call.posts) {
      const instead = models.instead(call);
      if (instead === 'cut') return { ...of, text: '{"findings":[', cutOff: { maxTokens: request.maxTokens } };
      return { ...of, text: instead === 'broken' ? 'no' : JSON.stringify(instead === 'careless' ? careless(call.posts, models.calls.length) : reading(call.posts)) };
    }
    const answer = body.sets
      ? { sets: body.sets.map((s) => ({ set: s.set, same: [] })) }
      : request.system.includes('"groups"')
        ? { groups: [] }
        : { sections: [{ title: '', statements: [{ text: 'A.', findings: [1, 2] }] }] };
    return { ...of, text: JSON.stringify(answer) };
  }),
}));

const readerCalls = () => (models.calls as Call[]).filter((c) => c.posts);

let t: Awaited<ReturnType<typeof commentsApp>>;
const gateway = fakeGateway();
beforeAll(async () => {
  t = await commentsApp(async () => {
    const { registerProjects } = await import('../../src/server/api/projects.js');
    const { registerRuns } = await import('../../src/server/api/runs.js');
    const { registerQuestions } = await import('../../src/server/questions/routes.js');
    const { registerFindings } = await import('../../src/server/questions/findingRoutes.js');
    const { registerMissingParts } = await import('../../src/server/questions/missingRoutes.js');
    const { registerQuestionForm } = await import('../../src/server/questions/formRoutes.js');
    const { registerTrials } = await import('../../src/server/questions/trialRoutes.js');
    const { registerExport } = await import('../../src/server/export/routes.js');
    const { registerSelections } = await import('../../src/server/selections/routes.js');
    const { registerDeletion } = await import('../../src/server/api/deletion.js');
    const { registerComments } = await import('../../src/server/comments/routes.js');
    return appOf(registerProjects, registerRuns, registerQuestions(noCheck), registerFindings, registerMissingParts, registerQuestionForm, registerTrials, registerExport, registerSelections, registerDeletion, registerComments);
  }, { llm: { maxConcurrency: 1 } });
  gateway.install();
  (await import('../../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
});
beforeEach(() => {
  models.calls.length = 0;
  models.instead = () => undefined;
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await t.close();
});

let next = 0;
/** The comments with words of every post, by the post's number. */
const words = (postNo: number, i: number) => `Comment ${i} under post ${postNo}: the pier.`;
/**
 * Three kept posts: one with 130 comments, one with 5 and one without. Every fourth comment answers the
 * first of its thread, and three people and the channel write them.
 */
async function commented() {
  const n = ++next;
  const sizes = [130, 5];
  const username = `heron${n}`;
  const threads = sizes.map((size, p): CommentSpec[] =>
    Array.from({ length: size }, (_, i) => ({ sender: i === 2 ? 'self' : 'person', who: i % 3, text: i === 1 ? '' : words(p + 1, i) })),
  );
  const made = await seedSelection(t.fake, [
    {
      username,
      tgId: `${700 + n}`,
      posts: [
        ...threads.map((comments, p) => ({ msgId: p + 1, comments: comments.length, thread: { comments, size: comments.length }, text: `Post ${p + 1} says the pier is closed.` })),
        { msgId: 3, comments: 'none' as const, text: 'Post 3 says nothing of it.' },
      ],
    },
  ]);
  threads.forEach((comments, p) => answerPlaces(t.fake, username, p + 1, comments, comments.flatMap((_, i) => (i > 0 && i % 4 === 0 ? [[i, 0] as [number, number]] : []))));
  const { setId, set } = await t.fetchComments(made.selectionId, { perPost: 1000, total: 1000 });
  const asked = threads.flatMap((comments) => comments.map((c) => c.text!).filter(Boolean));
  return { ...made, setId, set, asked };
}

const ask = async (selectionId: string, more: object = {}) => {
  const { status, body } = await t.json('POST', `/api/selections/${selectionId}/analyses`, { question: 'What about the pier?', ...more });
  expect(status, JSON.stringify(body)).toBe(202);
  const run = await t.ended(body.runId);
  return { run, id: body.analysisId as string };
};
const view = async (id: string): Promise<AnalysisView> => (await t.json('GET', `/api/analyses/${id}`)).body.analysis;
const findingsOf = async (id: string): Promise<FindingView[]> => (await t.json('GET', `/api/analyses/${id}/findings`)).body.findings;
const snapshotOf = async (id: string) => {
  const db = await import('../../src/server/db.js');
  return JSON.parse((db.getDb().prepare('SELECT snapshot FROM analyses WHERE id = ?').get(id) as { snapshot: string }).snapshot);
};

/** The comments that the answered requests asked about, by their text. */
const askedIn = (calls: Call[]) => calls.flatMap((c) => c.posts!.flatMap((p) => (p.comments ?? []).filter((x) => !x.context).map((x) => x.text)));

function expectComplete(calls: Call[], asked: string[]) {
  expect([...askedIn(calls)].sort()).toEqual([...asked].sort());
  for (const post of calls.flatMap((c) => c.posts!)) {
    expect(post.text).toMatch(/^Post \d says .*\.$/);
    for (const c of post.comments ?? []) {
      // Every fourth answers the first comment of its thread, which stands beside it.
      const i = Number(/^Comment (\d+)/.exec(c.text)![1]);
      if (!c.context && i > 0 && i % 4 === 0) expect(post.comments![(c.answers as number) - 1]!.text).toMatch(/^Comment 0 /);
    }
  }
}

describe('a question that reads comments', () => {
  it('asks about every comment once, with its post, and counts every post once', async () => {
    const made = await commented();
    const { run, id } = await ask(made.selectionId, { comments: { set: made.setId } });
    expect(run.status, run.error).toBe('done');
    const calls = readerCalls();
    expect(calls.length).toBeGreaterThan(1);
    expectComplete(calls, made.asked);
    expect(run.stats.reading).toMatchObject({ posts: 3, postsRead: 3, partsFailed: 0 });
    const analysis = await view(id);
    expect(analysis).toMatchObject({ status: 'finished', posts: 3, postsRead: 3, postsWithFindings: 3, unverified: 0 });
    expect(analysis.findings).toBe(3 + made.asked.length);
    const findings = await findingsOf(id);
    const ofComments = findings.filter((f) => f.comment);
    expect(ofComments).toHaveLength(made.asked.length);
    expect(ofComments.every((f) => f.verified && f.url!.endsWith(`?comment=${f.comment!.msgId}`) && f.date !== null)).toBe(true);
    expect(new Set(ofComments.map((f) => f.comment!.by))).toEqual(new Set(['commenter', 'channel']));
    expect(await snapshotOf(id)).toMatchObject({
      version: 4,
      comments: { setId: made.setId, way: 'spread', perPost: 1000, read: made.asked.length, withoutWords: 2, exist: 135, postsWithComments: 2 },
    });
    // Nothing tells a model who wrote two comments but within one post.
    for (const call of models.calls as Call[]) expect(call.user).not.toMatch(/commenter (?:[4-9]|\d\d)/i);
  });

  it('offers and reads the comments of a selection where some posts have no answer from Jev', async () => {
    const comments: CommentSpec[] = [0, 1].map((i) => ({ sender: 'person', who: i, text: words(1, i) }));
    const username = `heron${++next}`;
    const made = await seedSelection(t.fake, [
      {
        username,
        tgId: `${700 + next}`,
        posts: [
          { msgId: 1, comments: 2, thread: { comments, size: 2 }, text: 'Post 1 says the pier is closed.' },
          { msgId: 2, comments: 5, unanswered: true },
        ],
      },
    ]);
    const { setId } = await t.fetchComments(made.selectionId);
    expect((await t.json('GET', `/api/selections/${made.selectionId}`)).body.selection.status).toBe('incomplete');

    const { form } = (await t.json<{ form: QuestionFormData }>('GET', `/api/selections/${made.selectionId}/question-form`)).body;
    expect(form.commentSets).toMatchObject([{ id: setId, comments: 2, posts: 1 }]);
    const page = renderToStaticMarkup(createElement(QuestionForm, { selectionId: made.selectionId, data: form, fromId: null, onAsk: async () => {} }));
    expect(page).toContain('Read the comments too');

    const { run, id } = await ask(made.selectionId, { comments: { set: setId } });
    expect(run.status, run.error).toBe('done');
    expectComplete(readerCalls(), comments.map((c) => c.text!));
    expect(await view(id)).toMatchObject({ status: 'finished', posts: 1, findings: 3 });
  });

  it('shows the comment behind a finding under its post and the comment it answers, with its writer’s number in that post only', async () => {
    const made = await commented();
    const { id } = await ask(made.selectionId, { comments: { set: made.setId } });
    const findings = await findingsOf(id);
    const of = (text: string) => findings.find((f) => f.quote === text)!;
    const post = async (number: number) => (await t.json('GET', `/api/analyses/${id}/findings/${number}/post`)).body.post;

    // Comment 8 answers the first comment of its thread, and is by the third person to write there.
    const shown = await post(of(words(1, 8)).number);
    expect(shown.text).toBe('Post 1 says the pier is closed.');
    expect(shown.comment).toMatchObject({ by: 'commenter', commenter: 3, text: words(1, 8), answers: { by: 'commenter', commenter: 1, text: words(1, 0) } });
    expect(shown.comment.url).toBe(of(words(1, 8)).url);
    expect((await post(of(words(2, 0)).number)).comment).toMatchObject({ commenter: 1, answers: null });
    expect((await post(of(words(1, 2)).number)).comment).toMatchObject({ by: 'channel' });
    expect((await post(of(words(1, 2)).number)).comment.commenter).toBeUndefined();
    // Of a post there is no comment, and no answer of the API but this one says a number.
    expect((await post(findings.find((f) => !f.comment)!.number)).comment).toBeUndefined();
    for (const route of ['', '/findings']) expect(JSON.stringify((await t.json('GET', `/api/analyses/${id}${route}`)).body)).not.toMatch(/"commenter":\d/);

    expect((await remove(`/api/comments/${made.setId}`)).res).toMatchObject({ status: 200 });
    expect((await post(of(words(1, 8)).number)).comment).toEqual({ deleted: true });
  });

  it('reads all of them when answers are cut off and parts are halved', async () => {
    const made = await commented();
    const answered: Call[] = [];
    models.instead = (call) => {
      const c = call as Call;
      if (askedIn([c]).length > 30 && c.maxTokens <= 16_000) return 'cut';
      answered.push(c);
      return undefined;
    };
    const { run, id } = await ask(made.selectionId, { comments: { set: made.setId } });
    expect(run.status, run.error).toBe('done');
    expectComplete(answered, made.asked);
    expect(await view(id)).toMatchObject({ status: 'finished', posts: 3, postsRead: 3, findings: 3 + made.asked.length });
    // Two halves of one post with several entries never give two findings the same place in the table.
    const db = (await import('../../src/server/db.js')).getDb();
    const places = db.prepare('SELECT part, position FROM findings WHERE analysis_id = ?').all(id) as { part: number; position: number }[];
    expect(new Set(places.map((p) => `${p.part} ${p.position}`)).size).toBe(places.length);
  });

  it('counts a post as read only when all its entries were, and reads what is missing', async () => {
    const made = await commented();
    // The entries with the later comments of the first post get nothing readable.
    models.instead = (call) => (askedIn([call as Call]).some((text) => text.startsWith('Comment 99 under post 1')) ? 'broken' : undefined);
    const { id } = await ask(made.selectionId, { comments: { set: made.setId } });
    const incomplete = await view(id);
    expect(incomplete).toMatchObject({ status: 'incomplete', posts: 3 });
    expect(incomplete.postsRead).toBeLessThan(3);
    const failedPosts = new Set(incomplete.parts.filter((p) => p.state !== 'read').flatMap((p) => p.ids!));
    expect(incomplete.postsRead).toBe(3 - failedPosts.size);
    const before = readerCalls().filter((c) => !askedIn([c]).some((text) => text.startsWith('Comment 99 under post 1')));
    models.instead = () => undefined;
    models.calls.length = 0;
    const { status, body } = await t.json('POST', `/api/analyses/${id}/missing-parts`);
    expect(status, JSON.stringify(body)).toBe(202);
    const run = await t.ended(body.runId);
    expect(run.status, run.error).toBe('done');
    expectComplete([...before, ...readerCalls()], made.asked);
    expect(run.stats.reading).toMatchObject({ posts: failedPosts.size, postsRead: failedPosts.size });
    expect(await view(id)).toMatchObject({ status: 'finished', postsRead: 3, findings: 3 + made.asked.length });
  });

  it('says how many comments were read, not how many were chosen, on the page, to the writer and in a request built again', async () => {
    const made = await commented();
    models.instead = (call) => (askedIn([call as Call]).some((text) => text.startsWith('Comment 99 under post 1')) ? 'broken' : undefined);
    const { id } = await ask(made.selectionId, { comments: { set: made.setId } });
    const unread = askedIn(readerCalls().filter((c) => models.instead(c) === 'broken' && !c.user.includes('Your previous')));
    const read = made.asked.length - new Set(unread).size;
    expect(read).toBeGreaterThan(0);
    expect(read).toBeLessThan(made.asked.length);
    expect((await view(id)).comments).toMatchObject({ read, chosen: made.asked.length });
    const sent = (models.calls as Call[]).filter((c) => !c.posts).map((c) => JSON.parse(c.user));
    expect(sent.at(-1).comments).toEqual({ read, of: 135, withFindings: read });
    const { rebuildReconcilerRequests } = await import('../../src/server/questions/rebuild.js');
    const rebuilt = rebuildReconcilerRequests(id);
    expect(rebuilt.map((r) => JSON.parse(r.user))).toEqual(sent.filter((u) => !u.sets));
    expect(rebuilt.at(-1)!.system).toBe((models.calls as Call[]).at(-1)!.system);
  });

  it('takes one finding from a text that stands in several entries, whatever the readers make of it', async () => {
    const made = await commented();
    models.instead = () => 'careless';
    const { id, run } = await ask(made.selectionId, { comments: { set: made.setId } });
    // What the store didn't add isn't counted either.
    expect(run.stats.reading!.findings).toBe(3 + made.asked.length);
    const once = (findings: FindingView[]) => {
      expect(findings).toHaveLength(3 + made.asked.length);
      expect(new Set(findings.map((f) => `${f.postId} ${f.comment?.msgId}`)).size).toBe(findings.length);
    };
    once(await findingsOf(id));
    const { body } = await t.json('POST', `/api/selections/${made.selectionId}/trials`, { question: 'What about the pier?', draw: 1, comments: { set: made.setId } });
    await t.ended(body.runId);
    once((await t.json('GET', `/api/trials/${body.trialId}`)).body.trial.findings);
  });

  it('can be tried on a few posts', async () => {
    const made = await commented();
    const columns = [{ name: 'echo', type: 'text', description: 'e', values: [] }];
    const { body } = await t.json('POST', `/api/selections/${made.selectionId}/trials`, { question: 'What about the pier?', columns, draw: 1, comments: { set: made.setId } });
    expect((await t.ended(body.runId)).status).toBe('done');
    const trial = (await t.json('GET', `/api/trials/${body.trialId}`)).body.trial;
    expect(trial.columns).toEqual(columns);
    const ofComments = trial.findings.filter((f: FindingView) => f.comment);
    expect(ofComments.every((f: FindingView) => f.url!.endsWith(`?comment=${f.comment!.msgId}`) && f.date !== null)).toBe(true);
    expect(trial).toMatchObject({ posts: 3, postsRead: 3, postsWithFindings: 3, unread: [], silent: [], comments: { read: made.asked.length } });
    expect(trial.findings).toHaveLength(3 + made.asked.length);
    expect(trial.findings.filter((f: FindingView) => f.comment?.by).length).toBe(made.asked.length);
    expectComplete(readerCalls(), made.asked);
  });

  it('counts no post of a trial as read where one of its entries wasn’t', async () => {
    const made = await commented();
    models.instead = (call) => {
      const texts = askedIn([call as Call]);
      // The first part holds two entries of the first post: it is halved, and one half fails.
      if (texts.length > 60) return 'cut';
      return texts.some((text) => text.startsWith('Comment 2 under post 1')) ? 'broken' : undefined;
    };
    const { body } = await t.json('POST', `/api/selections/${made.selectionId}/trials`, { question: 'What about the pier?', draw: 1, comments: { set: made.setId } });
    await t.ended(body.runId);
    expect((await t.json('GET', `/api/trials/${body.trialId}`)).body.trial).toMatchObject({ posts: 3, postsRead: 2 });
  });

  it('keeps which comment a finding is of when the answer is written again', async () => {
    const made = await commented();
    const { id } = await ask(made.selectionId, { comments: { set: made.setId } });
    const { body } = await t.json('POST', `/api/analyses/${id}/rewrite`);
    expect((await t.ended(body.runId)).status).toBe('done');
    expect((await snapshotOf(body.analysisId)).version).toBe(4);
    const [first, second] = [await findingsOf(id), await findingsOf(body.analysisId)];
    expect(second.map((f) => f.comment)).toEqual(first.map((f) => f.comment));
  });

  it('refuses a set that isn’t of the selection', async () => {
    const one = await commented();
    const two = await commented();
    const { status, body } = await t.json('POST', `/api/selections/${one.selectionId}/analyses`, { question: 'q', comments: { set: two.setId } });
    expect(status).toBe(400);
    expect(body.error).toContain('comment set');
  });
});

const remove = async (url: string) => {
  const { body } = await t.json('GET', `${url}/deletion`);
  return { list: body.list, inUse: body.inUse, res: await t.json('DELETE', url, { token: body.token }) };
};
/** Whether the database, with its log, holds these letters anywhere in its bytes. */
const inFile = (word: string) =>
  ['db.sqlite', 'db.sqlite-wal'].some((name) => {
    const file = path.join(t.tmp, name);
    return fs.existsSync(file) && fs.readFileSync(file).includes(word);
  });

/** One post whose comment holds a word that stands nowhere else, asked, tried and written again. */
async function quoted(word: string) {
  const n = ++next;
  const made = await seedSelection(t.fake, [
    { username: `ibis${n}`, tgId: `${900 + n}`, posts: [{ msgId: 1, comments: 2, thread: { comments: [{ text: `The ${word} stays.` }, { text: 'Fine.' }] }, text: 'Post 1 says the pier is closed.' }] },
  ]);
  const { setId } = await t.fetchComments(made.selectionId);
  const question = { question: 'What about the pier?', columns: [{ name: 'echo', type: 'text', description: 'e' }], comments: { set: setId } };
  const { id } = await ask(made.selectionId, question);
  const tried = await t.json('POST', `/api/selections/${made.selectionId}/trials`, { ...question, draw: 1 });
  await t.ended(tried.body.runId);
  const again = await t.json('POST', `/api/analyses/${id}/rewrite`);
  await t.ended(again.body.runId);
  return { ...made, setId, id, copy: again.body.analysisId as string };
}

describe('deleting what comments were quoted from', () => {
  it('keeps the analyses and their quotes when the set goes, says so before, and refuses what no longer works', async () => {
    const one = await quoted('quokkaberth');
    const { list, res } = await remove(`/api/comments/${one.setId}`);
    expect(list.quotedBy.map((a: { id: string }) => a.id)).toEqual([one.id, one.copy]);
    expect(list.trials).toBe(1);
    expect(res.status).toBe(200);
    const found = (await findingsOf(one.id)).filter((f) => f.comment);
    expect(found.map((f) => f.quote)).toContain('The quokkaberth stays.');
    expect(found.every((f) => f.date === null && f.comment!.by === null && f.url!.includes('?comment='))).toBe(true);
    expect((await view(one.id)).comments).toMatchObject({ deleted: true, read: 2 });
    for (const route of ['rewrite', 'missing-parts']) {
      const refused = await t.json('POST', `/api/analyses/${one.id}/${route}`);
      expect(refused.status, route).toBeGreaterThanOrEqual(400);
    }
    expect((await t.json('POST', `/api/analyses/${one.id}/rewrite`)).body.error).toContain('deleted');
  });

  // A finished analysis is refused before its set is looked at, so this one has its parts still to read.
  it('reads no missing parts once the set is deleted', async () => {
    const one = await quoted('dugongslip');
    models.instead = () => 'broken';
    const unread = await ask(one.selectionId, { comments: { set: one.setId } });
    await remove(`/api/comments/${one.setId}`);
    expect((await t.json('POST', `/api/analyses/${unread.id}/missing-parts`)).body.error).toBe(MISSING_PARTS_GONE);
  });

  it.each([
    ['analyses', 'before it'],
    ['selection', 'before it'],
    ['selection', 'with it'],
    ['collection', 'before it'],
    ['collection', 'with it'],
    ['project', 'before it'],
    ['project', 'with it'],
  ])('takes the quotes out of the file with the %s, the set deleted %s', async (kind, when) => {
    const word = `wombatjetty${kind}${when.split(' ')[0]}`;
    const one = await quoted(word);
    // Without the set, the word stands only in what the analyses and the trial hold.
    if (when === 'before it') await remove(`/api/comments/${one.setId}`);
    expect(inFile(word)).toBe(true);
    if (kind === 'analyses') {
      for (const id of [one.id, one.copy]) expect((await remove(`/api/analyses/${id}`)).res.status).toBe(200);
    } else {
      expect((await remove(`/api/${kind}s/${{ selection: one.selectionId, collection: one.collectionId, project: one.projectId }[kind]}`)).res.status).toBe(200);
    }
    expect(inFile(word)).toBe(false);
  });

  it('takes the trials that read the set with an analysis that quotes from it', async () => {
    const one = await quoted('numbatquay');
    const { list } = await remove(`/api/analyses/${one.id}`);
    expect(list.trials).toBe(1);
  });
});

describe('the form of a question and the comment sets of the selection', () => {
  const formOf = async (selectionId: string, query = '') => (await t.json('GET', `/api/selections/${selectionId}/question-form${query}`)).body.form;

  it('offers the finished sets with their numbers, the estimate counts them and a later form starts from them', async () => {
    const made = await commented();
    const form = await formOf(made.selectionId);
    expect(form.commentSets).toMatchObject([{ id: made.setId, way: 'spread', comments: made.asked.length, posts: 2 }]);
    const estimate = async (more: object) => (await t.json('POST', `/api/selections/${made.selectionId}/question-estimate`, { question: 'What about the pier?', columns: [], ...more })).body.estimate;
    // With prices, so that there is a cost to compare.
    const { listModels } = await import('../../src/server/llm.js');
    const { getConfig } = await import('../../src/server/config.js');
    const { readerModel, filterModel, reconcilerModel, writerModel } = getConfig().llm;
    const chat = [readerModel || filterModel, reconcilerModel || writerModel].map((id) => ({ id, name: id, promptPrice: 1, completionPrice: 4 }));
    vi.mocked(listModels).mockResolvedValue({ chat, decisions: [] } as never);
    const withThem = await estimate({ comments: { set: made.setId } }).finally(() => vi.mocked(listModels).mockResolvedValue({ chat: [], decisions: [] }));
    expect(withThem.comments).toEqual({ read: made.asked.length, posts: 2 });
    expect(withThem.without.costUsd).toBeGreaterThan(0);
    expect(withThem.costUsd).toBeGreaterThan(withThem.without.costUsd);
    expect((await estimate({})).comments).toBeUndefined();
    const { id } = await ask(made.selectionId, { comments: { set: made.setId } });
    expect((await formOf(made.selectionId, `?from=${id}`)).from.commentSet).toBe(made.setId);
    const plain = await ask(made.selectionId);
    expect((await formOf(made.selectionId, `?from=${plain.id}`)).from.commentSet).toBeUndefined();
  });

  it('counts no comment as readable that holds only blanks, also other ones than spaces, as no reader gets it', async () => {
    const made = await commented();
    const { getDb } = await import('../../src/server/db.js');
    getDb().prepare("UPDATE comments SET text = ? WHERE set_id = ? AND text = ?").run('\n\u00a0\t', made.setId, made.asked[0]!);
    const [set] = (await formOf(made.selectionId)).commentSets;
    expect(set.comments).toBe(made.asked.length - 1);
    const estimate = (await t.json('POST', `/api/selections/${made.selectionId}/question-estimate`, { question: 'What about the pier?', columns: [], comments: { set: made.setId } })).body.estimate;
    expect(estimate.comments.read).toBe(set.comments);
  });
});

describe('the export of a question that read comments', () => {
  const exportOf = async (id: string) => unzip((await t.app.inject({ method: 'GET', url: `/api/analyses/${id}/export` })).rawPayload);

  it('says of each finding whether a post or a comment says it, by the kind of its author alone', async () => {
    const made = await commented();
    const { id } = await ask(made.selectionId, { comments: { set: made.setId } });
    const files = await exportOf(id);
    const [header, ...rows] = parseCsv(files['findings.csv']!);
    const column = (name: string) => header!.indexOf(name);
    const ofComment = rows.find((r) => r[column('quote')] === words(1, 2))!;
    expect(ofComment[column('said in')]).toBe('comment');
    expect(ofComment[column('author of the comment')]).toBe('the channel');
    expect(ofComment[column('link')]).toMatch(/\?comment=\d+$/);
    expect(rows.find((r) => r[column('quote')]!.startsWith('Post 1 says'))!.slice(column('said in'), column('said in') + 2)).toEqual(['post', '']);
    const note = files['method.md']!.replaceAll('\\', '');
    expect(note).toContain('Comments read too: 133 under 2 posts, all that these posts have but for 2 without words.');
    expect(files['answer.md']).toContain('Comment under a post of');
    for (const [name, text] of Object.entries(files)) expect(text, name).not.toMatch(/commenter [1-9]\b|commenter \d\d/i);
  });

  it('notes what the comment set was fetched with, what a commenter is and whose work is what', async () => {
    const made = await commented();
    const { id } = await ask(made.selectionId, { comments: { set: made.setId } });
    const note = (await exportOf(id))['method.md']!.replaceAll('\\', '');
    expect(note).toMatch(/The comment set was fetched on \d{4}-\d{2}-\d{2} \d\d:\d\d UTC/);
    expect(note).toContain('spread from the first to the last under each post, at most 1,000 a post and 1,000 in all, from every kept post.');
    expect(note).toContain('a stance with a confidence under 60 % counts as unsure');
    expect(note).toContain('a comment counts as hostile from 50 % on');
    expect(note).toContain('where that one wasn’t fetched, neither they nor Jev had it');
    expect(note).toContain('are no commenters');
    expect(note).toContain('add nobody up over posts');
    expect(note).toContain('They give no commenter a number.');
    expect(note).toContain('not to one argument');
    expect(note).toContain('counted by the app; the statement itself is a model’s');
    expect(note).toContain('a comment, not known which');
    // Once each.
    for (const once of [/counted by the app/g, /hint and not a result/g, /neither they nor Jev/g, /one argument/g]) expect(note.match(once), String(once)).toHaveLength(1);
  });

  it('says nothing of statements and sides where no answer was written and no comment was read', async () => {
    const made = await commented();
    models.instead = () => 'broken';
    const { id } = await ask(made.selectionId, { comments: { set: made.setId } });
    const note = (await exportOf(id))['method.md']!.replaceAll('\\', '');
    expect(note).toContain('Comments read too: none, of ');
    expect(note).not.toMatch(/Behind a statement|stand to their posts|gave each side/);
  });

  it('still notes how the set was chosen when the set was deleted', async () => {
    const made = await commented();
    const { id } = await ask(made.selectionId, { comments: { set: made.setId } });
    const { body } = await t.json('GET', `/api/comments/${made.setId}/deletion`);
    await t.json('DELETE', `/api/comments/${made.setId}`, { token: body.token });
    const note = (await exportOf(id))['method.md']!.replaceAll('\\', '');
    expect(note).toContain('at most 1,000 a post and 1,000 in all');
    expect(note).toContain('The comments were deleted.');
    expect(note).not.toContain('counts as hostile');
  });

  it('leaves the files of a question without comments as they were', async () => {
    const made = await commented();
    const { id } = await ask(made.selectionId);
    const files = await exportOf(id);
    expect(parseCsv(files['findings.csv']!)[0]).not.toContain('said in');
    expect(files['method.md']).not.toMatch(/comment/i);
  });
});

/** What the stored rows of a set say, counted here and not by the app's code. */
async function stored(setId: string) {
  const db = (await import('../../src/server/db.js')).getDb();
  const one = (sql: string) => Object.values(db.prepare(sql).get(setId) as object)[0] as number;
  const chosen = "FROM comments WHERE set_id = ? AND context = 0 AND trim(text) <> ''";
  return {
    texts: (db.prepare(`SELECT text ${chosen}`).all(setId) as { text: string }[]).map((r) => r.text),
    context: (db.prepare('SELECT text FROM comments WHERE set_id = ? AND context = 1').all(setId) as { text: string }[]).map((r) => r.text),
    read: one(`SELECT count(*) ${chosen}`),
    posts: one(`SELECT count(DISTINCT post_id) ${chosen}`),
  };
}

describe('every way of choosing comments', () => {
  it.each([
    ['spread', { choose: 'spread', perPost: 20 }],
    ['newest', { choose: 'newest', perPost: 20 }],
    ['the most reactions or replies', { choose: 'most', perPost: 20 }],
    ['a share of each post’s', { choose: 'spread', share: 10, perPost: 1000 }],
  ])('%s: each chosen comment is read with its post, and counted as the rows are', async (_name, choice) => {
    const made = await commented();
    const { setId } = await t.fetchComments(made.selectionId, choice);
    const rows = await stored(setId);
    expect(rows.read).toBeGreaterThan(0);
    // A reader that also notes what is there for context.
    models.instead = () => 'careless';
    const { id } = await ask(made.selectionId, { comments: { set: setId } });
    expect((await snapshotOf(id)).comments.share).toBe('share' in choice ? choice.share : null);
    expect([...askedIn(readerCalls())].sort()).toEqual([...rows.texts].sort());
    // Comments that are only there for context are sent beside and never asked about.
    const context = readerCalls().flatMap((c) => c.posts!.flatMap((p) => (p.comments ?? []).filter((x) => x.context).map((x) => x.text)));
    for (const text of rows.context.filter(Boolean)) expect(askedIn(readerCalls())).not.toContain(text);
    expect(context.every((text) => rows.context.includes(text) || rows.texts.includes(text))).toBe(true);
    const analysis = await view(id);
    expect(analysis.comments).toMatchObject({ read: rows.read, postsWithComments: rows.posts });
    const writer = (models.calls as Call[]).find((c) => !c.posts && c.user.includes('"commentCounts"'))!;
    expect(JSON.parse(writer.user.split('\n\nYour previous')[0]!).comments).toMatchObject({ read: rows.read });
    const findings = await findingsOf(id);
    expect(findings.filter((f) => f.comment).map((f) => f.quote).sort()).toEqual([...rows.texts].sort());
  });
});
