import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from '../fixtures/bubble.js';
import { staged } from '../fixtures/staged.js';
import { wholeWords } from '../helpers/wholeWords.js';
import type { AnalysisView, FindingView, QuestionSummary } from '../../src/shared/questions.js';
import type { ProjectCollections, SelectionDetail } from '../../src/shared/collections.js';
import type { PostPage } from '../../src/shared/postPages.js';
import { appOf, noCheck } from '../helpers/appOf.js';

/**
 * From a result to the next question and to a selection of the posts it found (#113), through the
 * HTTP API with a fake model gateway.
 */

fs.writeFileSync(
  process.env.CONFIG_PATH!,
  patchedConfig([
    ["readerModel: ''", 'readerModel: test/reader'],
    ["reconcilerModel: ''", 'reconcilerModel: test/reconciler'],
    ['partChars: 12000', 'partChars: 900'],
  ]),
);

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let app: FastifyInstance;

const usage = { inputTokens: 1000, outputTokens: 300, costUsd: 0.001 };
type Asked = Record<string, any>;
const bodyOf = (user: string): Asked => JSON.parse(user.split('\n\nYour previous answer was rejected')[0]!);

let reader: (req: Asked) => unknown;
let reconciler: (req: Asked) => unknown;
/** The writer's document, made from the ids it gives the posts in its prompt. */
let writerDoc: ((idOf: (text: string) => string) => unknown) | undefined;
let readerCalls: Asked[] = [];

/** Two findings from every post, the second of the post's other words, so that posts come twice. */
const twoPerPost = (req: Asked) => ({
  findings: req.posts.flatMap((p: Asked) => [
    { post: p.post, quote: wholeWords(p.text, 0, 20), translation: `tr ${p.post}`, values: { Side: 'for' } },
    { post: p.post, quote: wholeWords(p.text, 25, 45), translation: `tr2 ${p.post}`, values: { Side: 'against' } },
  ]),
});
const nameAll = (req: Asked) => ({
  sections: [{ title: 'Positions', statements: [{ text: 'Said.', findings: req.findings.map((f: Asked) => f.finding) }] }],
  groups: [],
  names: [],
});

const words = (seed: number) => Array.from({ length: 14 }, (_, i) => createHash('sha256').update(`${seed}.${i}`).digest('hex').slice(0, 6)).join(' ');
const posts = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ text: `Statement: ${words(from + i)}`, views: 1000 }));
const world: World = {
  channels: { alpha: channel('1', 'alpha', 'Alpha'), beta: channel('2', 'beta', 'Beta') },
  similar: { alpha: ['beta'], beta: [] },
  posts: { alpha: posts(0, 14), beta: posts(100, 9) },
};

let projectId = '';
let selectionId = '';
let digestId = '';

beforeAll(async () => {
  ({ db, llm, startRun } = await loadPipeline());
  const { registerNewSelection } = await import('../../src/server/api/newSelection.js');
  const { registerAnalyses } = await import('../../src/server/analyses/routes.js');
  const { registerQuestions } = await import('../../src/server/questions/routes.js');
  const { registerFindings } = await import('../../src/server/questions/findingRoutes.js');
  const { registerFollowUp } = await import('../../src/server/questions/toSelectionRoutes.js');
  const { registerMissingParts } = await import('../../src/server/questions/missingRoutes.js');
  const { registerQuestionForm } = await import('../../src/server/questions/formRoutes.js');
  const { registerTrials } = await import('../../src/server/questions/trialRoutes.js');
  const { registerCollections } = await import('../../src/server/api/collections.js');
  const { registerSelections } = await import('../../src/server/selections/routes.js');
  const { registerCompare } = await import('../../src/server/selections/compareRoutes.js');
  const { registerDeletion } = await import('../../src/server/api/deletion.js');
  app = appOf(registerNewSelection, registerAnalyses, registerQuestions(noCheck), registerFindings, registerFollowUp, registerMissingParts, registerQuestionForm, registerTrials, registerCollections, registerSelections, registerCompare, registerDeletion);
  (await import('../../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  setWorld(world);
  const fallback = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    if (opts.model === 'test/writer' && writerDoc) {
      const ids = new Map(
        [...opts.user.matchAll(/"id": "([^"]+)"[^}]*?"text": ("(?:[^"\\]|\\.)*")/g)].map((m) => [JSON.parse(m[2]!) as string, m[1]!]),
      );
      return { model: opts.model, usage, text: JSON.stringify(writerDoc((text) => ids.get(text)!)) };
    }
    const answer = opts.model === 'test/reader' ? reader : opts.model === 'test/reconciler' ? (req: Asked) => staged(req, reconciler) : null;
    if (!answer) return fallback(opts);
    const req = bodyOf(opts.user);
    if (answer === reader) readerCalls.push(req);
    const given = await answer(req);
    return { model: opts.model, usage, text: typeof given === 'string' ? given : JSON.stringify(given) };
  });
  const project = db.createProject({
    name: 'Harbour',
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'harbour life', coverage: ['walls'], sections: ['What happened'], sourceNote: '', filterRules: [] },
    seeds: [world.channels.alpha!].map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings: { depth: 2, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
  });
  projectId = project.id;
  const run = await waitForRun(db, (await startRun(projectId)).runId);
  selectionId = run.selectionId!;
  digestId = run.digestId!;
});

beforeEach(() => {
  reader = twoPerPost;
  reconciler = nameAll;
  writerDoc = undefined;
  readerCalls = [];
});

const call = async <T>(method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T };
};

const COLUMNS = [{ name: 'Side', description: 'for or against', type: 'list', values: ['for', 'against'] }];

async function ask(of = selectionId, extra: object = {}) {
  const res = await call<{ runId: string; analysisId: string; error?: string }>('POST', `/api/selections/${of}/analyses`, {
    question: 'Who is for the wall?',
    columns: COLUMNS,
    ...extra,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  const run = await waitForRun(db, res.body.runId);
  return { ...res.body, run };
}
const analysisOf = async (id: string) => (await call<{ analysis: AnalysisView }>('GET', `/api/analyses/${id}`)).body.analysis;
const findingsOf = async (id: string) => (await call<{ findings: FindingView[] }>('GET', `/api/analyses/${id}/findings`)).body.findings;
const selectionOf = async (id: string) => (await call<{ selection: SelectionDetail }>('GET', `/api/selections/${id}`)).body.selection;
const postsOf = async (id: string) => (await call<PostPage>('GET', `/api/selections/${id}/posts?limit=200`)).body;
const collections = async () => (await call<ProjectCollections>('GET', `/api/projects/${projectId}/collections`)).body;
const questionsOfProject = async () => (await call<{ analyses: QuestionSummary[] }>('GET', `/api/projects/${projectId}/analyses`)).body.analyses;

interface Chosen {
  selectionId: string;
  posts: number;
  withoutPost: number;
  excludedLeftOut: number;
  error?: string;
}
const choose = (id: string, payload: object) => call<Chosen>('POST', `/api/analyses/${id}/selection`, payload);
const keyOf = (p: { channelTgId: string; msgId: number }) => `${p.channelTgId}:${p.msgId}`;
/** The posts of a selection that are kept, as channel and message. */
const keptOf = (id: string) => db.listPosts(id, { stage: 'jev' }).map(keyOf).sort();
const keysOfPosts = (ids: number[], of = selectionId) => db.listPosts(of, { ids }).map(keyOf).sort();

/** The chat and Jev requests made so far, to show that nothing is asked. */
const requests = () => vi.mocked(llm.chat).mock.calls.length + vi.mocked(llm.decide).mock.calls.length;

describe('a new selection from findings', () => {
  it('has exactly the marked posts, each once, and says that they were chosen from findings', async () => {
    const { analysisId } = await ask();
    const findings = await findingsOf(analysisId);
    const marked = findings.filter((f) => f.number <= 5); // two findings each for the first posts
    const before = requests();
    const res = await choose(analysisId, { ids: marked.map((f) => f.id) });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const want = keysOfPosts([...new Set(marked.map((f) => f.postId!))]);
    expect(res.body).toMatchObject({ posts: want.length, withoutPost: 0, excludedLeftOut: 0 });
    expect(keptOf(res.body.selectionId)).toEqual(want);
    expect(requests()).toBe(before);

    const all = db.listPosts(res.body.selectionId);
    expect(all).toHaveLength(db.listPosts(selectionId).length);
    for (const p of all) {
      expect(p.jev?.reason).toBe(want.includes(keyOf(p)) ? 'from_findings' : 'not_in_findings');
    }
    const shown = await selectionOf(res.body.selectionId);
    expect(shown).toMatchObject({ status: 'finished', costUsd: 0, stages: { read: all.length, kept: want.length, droppedByJev: all.length - want.length } });
    expect(shown.snapshot?.startedFrom).toEqual({
      origin: 'recorded',
      recorded: expect.objectContaining({ selectionId, analysisId, question: 'Who is for the wall?', chosen: 'marked', findings: 5 }),
    });
    expect((await postsOf(res.body.selectionId)).counts.reasons.map((r) => r.reason).sort()).toEqual(['from_findings', 'not_in_findings']);
  });

  it('takes all findings under the filter, without the excluded ones, and records the filter', async () => {
    const { analysisId } = await ask();
    const findings = await findingsOf(analysisId);
    const against = findings.filter((f) => f.values[0]!.value === 'against');
    await call('POST', `/api/analyses/${analysisId}/findings/exclude`, { numbers: [against[0]!.number] });
    const res = await choose(analysisId, { filter: 'c0=against' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.excludedLeftOut).toBe(1);
    expect(keptOf(res.body.selectionId)).toEqual(keysOfPosts([...new Set(against.slice(1).map((f) => f.postId!))]));
    expect((await selectionOf(res.body.selectionId)).snapshot?.startedFrom).toMatchObject({
      recorded: { chosen: 'filtered', filter: 'c0=against', findings: against.length - 1, excludedLeftOut: 1 },
    });
  });

  it('leaves out a finding with an unknown post, and says how many', async () => {
    reader = (req) => ({
      findings: [
        { post: req.posts[0].post, quote: wholeWords(req.posts[0].text, 0, 20), translation: 't', values: { Side: 'for' } },
        { post: 9999, quote: 'never said', translation: 't', values: { Side: 'for' } },
      ],
    });
    const { analysisId } = await ask();
    const findings = await findingsOf(analysisId);
    expect(findings.some((f) => f.postId === null)).toBe(true);
    const res = await choose(analysisId, { ids: findings.map((f) => f.id) });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.withoutPost).toBe(findings.filter((f) => f.postId === null).length);
    expect(keptOf(res.body.selectionId)).toHaveLength(res.body.posts);
    const none = await choose(analysisId, { ids: findings.filter((f) => f.postId === null).map((f) => f.id) });
    expect(none.status).toBe(400);
  });

  it('can be asked, digested and compared, and offers no thresholds to copy', async () => {
    const { analysisId } = await ask();
    const findings = await findingsOf(analysisId);
    const { selectionId: chosen, posts: n } = (await choose(analysisId, { ids: [findings[0]!.id, findings[4]!.id] })).body;
    expect(n).toBe(2);

    readerCalls = [];
    const again = await ask(chosen);
    expect(again.run.status, again.run.error ?? '').toBe('done');
    expect(readerCalls.flatMap((c) => c.posts)).toHaveLength(2);

    const digest = await call<{ runId: string; error?: string }>('POST', `/api/selections/${chosen}/digests`);
    expect(digest.status, JSON.stringify(digest.body)).toBe(202);
    const run = await waitForRun(db, digest.body.runId);
    expect(run.status, run.error ?? '').toBe('done');

    const compare = (await call<{ compare: { fields: { key: string }[]; groups: { both: number; onlyFirst: number } } }>('GET', `/api/compare/${selectionId}/${chosen}`)).body
      .compare;
    expect(compare.fields.map((f) => f.key)).not.toContain('startedFrom');
    expect(compare.groups.both).toBe(2);

    for (const url of [`/api/selections/${chosen}/preview`, `/api/selections/${chosen}/selections`]) {
      const refused = await call<{ error: string }>('POST', url, { relevanceThreshold: 0.1 });
      expect(refused.status).toBe(400);
      expect(refused.body.error).toMatch(/chosen from findings/);
    }
  });

  it('refuses while the answer is being written', async () => {
    let free = () => {};
    const held = new Promise<void>((go) => (free = go));
    reconciler = async (req) => ('posts' in req ? (await held, nameAll(req)) : nameAll(req));
    const started = await call<{ runId: string; analysisId: string }>('POST', `/api/selections/${selectionId}/analyses`, { question: 'q', columns: COLUMNS });
    await vi.waitFor(async () => expect((await findingsOf(started.body.analysisId)).length).toBeGreaterThan(0));
    const refused = await choose(started.body.analysisId, { ids: [(await findingsOf(started.body.analysisId))[0]!.id] });
    free();
    await waitForRun(db, started.body.runId);
    expect(refused.status).toBe(409);
  });

  it('says what is wrong with a choice, and keeps a name that was given', async () => {
    const { analysisId } = await ask();
    const [first] = await findingsOf(analysisId);
    expect((await choose(analysisId, { ids: [999999] })).body.error).toBe('No finding was chosen.');
    expect((await choose(analysisId, { ids: [first!.id], filter: '' })).body.error).toBe('Send the marked findings or a filter.');
    const made = await choose(analysisId, { ids: [first!.id], name: 'For the harbour' });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect((await selectionOf(made.body.selectionId)).name).toBe('For the harbour');
  });

  it('refuses while the question is read, and without findings to take', async () => {
    let free = () => {};
    const held = new Promise<void>((go) => (free = go));
    // Some parts are read and have their findings, the others are still waited for.
    reader = async (req) => {
      if (req.posts.some((p: Asked) => p.channel === 'Beta')) await held;
      return twoPerPost(req);
    };
    const started = await call<{ runId: string; analysisId: string }>('POST', `/api/selections/${selectionId}/analyses`, { question: 'q', columns: COLUMNS });
    await vi.waitFor(async () => expect((await findingsOf(started.body.analysisId)).length).toBeGreaterThan(0));
    const reading = await choose(started.body.analysisId, { filter: '' });
    free();
    await waitForRun(db, started.body.runId);
    expect([reading.status, reading.body.error]).toEqual([409, expect.stringContaining('being worked on')]);

    reader = twoPerPost;
    const { analysisId } = await ask();
    expect((await choose(analysisId, {})).status).toBe(400);
    expect((await choose(analysisId, { ids: [], filter: '' })).status).toBe(400);
    expect((await choose(analysisId, { ids: [999999] })).status).toBe(400);
    expect((await choose('ana_nothing', { ids: [1] })).status).toBe(404);
  });
});

describe('a question on only the posts a result cites', () => {
  it('reads exactly the posts of the verified, not excluded findings that the answer names', async () => {
    reconciler = (req) => ({
      sections: [{ title: 'P', statements: [{ text: 'x', findings: req.findings.slice(0, 6).map((f: Asked) => f.finding) }] }],
      groups: [],
      names: [],
    });
    // Close to the post's words, which the page then shows, but not verified (#127).
    const reworded = (text: string) => wholeWords(text, 0, 45).replace('Statement', 'Statment');
    reader = (req) => ({
      findings: req.posts.map((p: Asked) => ({ post: p.post, quote: p.post === 2 ? 'made up' : p.post === 3 ? reworded(p.text) : wholeWords(p.text, 0, 20), translation: 't', values: { Side: 'for' } })),
    });
    const { analysisId } = await ask();
    const findings = await findingsOf(analysisId);
    expect(findings.some((f) => !f.verified && f.postId !== null && f.readerQuote !== null)).toBe(true);
    const answer = (await analysisOf(analysisId)).answer!;
    const named = new Set(answer.sections.flatMap((s) => s.statements.flatMap((t) => t.findings)));
    const excluded = [...named][1]!;
    await call('POST', `/api/analyses/${analysisId}/findings/exclude`, { numbers: [excluded] });
    const want = keysOfPosts(findings.filter((f) => named.has(f.number) && f.number !== excluded).map((f) => f.postId!));
    expect(want.length).toBeGreaterThan(0);

    const scope = { only: { kind: 'analysis', id: analysisId } };
    const estimate = (await call<{ estimate: { posts: number } }>('POST', `/api/selections/${selectionId}/question-estimate`, scope)).body.estimate;
    expect(estimate.posts).toBe(want.length);
    const form = (await call<{ form: { after: { posts: number; all: number } } }>('GET', `/api/selections/${selectionId}/question-form?after=analysis:${analysisId}`)).body.form;
    expect(form.after).toMatchObject({ posts: want.length, all: db.listPosts(selectionId, { stage: 'jev' }).length });

    readerCalls = [];
    const next = await ask(selectionId, scope);
    expect(readerCalls.flatMap((c) => c.posts)).toHaveLength(want.length);
    const view = await analysisOf(next.analysisId);
    expect(view).toMatchObject({ posts: want.length, postsRead: want.length, only: { kind: 'analysis', id: analysisId, posts: want.length, deleted: false } });
    expect(keysOfPosts((await findingsOf(next.analysisId)).map((f) => f.postId!)).filter((k, i, a) => a.indexOf(k) === i)).toEqual(want);

    // Its trial and the trial's price count these posts only.
    const priced = (await call<{ estimate: { trial: { posts: number } } }>('POST', `/api/selections/${selectionId}/question-estimate`, { ...scope, draw: 1 })).body.estimate;
    expect(priced.trial.posts).toBe(want.length);
    readerCalls = [];
    const trial = await call<{ runId: string; trialId: string }>('POST', `/api/selections/${selectionId}/trials`, { question: 'Who is for the wall?', columns: COLUMNS, ...scope, draw: 1 });
    expect(trial.status, JSON.stringify(trial.body)).toBe(202);
    await waitForRun(db, trial.body.runId);
    expect(readerCalls.flatMap((c) => c.posts)).toHaveLength(want.length);

    // Asked again from it: the same posts, also after the first result changed.
    await call('POST', `/api/analyses/${analysisId}/findings/include`, { numbers: [excluded] });
    readerCalls = [];
    const repeated = await ask(selectionId, { only: { kind: 'repeat', id: next.analysisId } });
    expect(readerCalls.flatMap((c) => c.posts)).toHaveLength(want.length);
    expect((await analysisOf(repeated.analysisId)).only).toMatchObject({ kind: 'analysis', id: analysisId });
  });

  it('reads the missing parts of the cited posts again, and rebuilds the requests of these posts', async () => {
    // Of every other post, so of both channels.
    reconciler = (req) => ({
      sections: [{ title: 'P', statements: [{ text: 'x', findings: req.findings.filter((_: Asked, i: number) => i % 4 === 0).map((f: Asked) => f.finding) }] }],
      groups: [],
      names: [],
    });
    const narrow = await ask();
    reconciler = nameAll;
    reader = (req) => (req.posts.some((p: Asked) => p.channel === 'Beta') ? 'broken' : twoPerPost(req));
    const next = await ask(selectionId, { only: { kind: 'analysis', id: narrow.analysisId } });
    const before = await analysisOf(next.analysisId);
    expect(before.posts).toBeLessThan(23);
    expect(before.postsRead).toBeGreaterThan(0);
    expect(before.postsRead).toBeLessThan(before.posts);
    expect(before.status).toBe('incomplete');

    reader = twoPerPost;
    readerCalls = [];
    const again = await call<{ runId: string }>('POST', `/api/analyses/${next.analysisId}/missing-parts`);
    expect(again.status, JSON.stringify(again.body)).toBe(202);
    await waitForRun(db, again.body.runId);
    expect(readerCalls.flatMap((c) => c.posts)).toHaveLength(before.posts - before.postsRead);
    const done = await analysisOf(next.analysisId);
    expect(done).toMatchObject({ status: 'finished', posts: before.posts, postsRead: before.posts });

    const { rebuildRequests } = await import('../../src/server/questions/rebuild.js');
    const texts = rebuildRequests(next.analysisId).flatMap((r) => (JSON.parse(r.user).posts as Asked[]).map((p) => p.text as string));
    const ids = db.listPosts(selectionId).filter((p) => texts.includes(p.text)).map(keyOf).sort();
    expect(texts).toHaveLength(before.posts);
    expect(ids).toEqual([...new Set(keysOfPosts((await findingsOf(next.analysisId)).map((f) => f.postId!)))]);
  });

  it('takes all verified findings when there is no answer', async () => {
    reconciler = () => 'broken';
    const { analysisId } = await ask();
    const findings = await findingsOf(analysisId);
    const want = new Set(findings.filter((f) => f.verified).map((f) => f.postId));
    reconciler = nameAll;
    readerCalls = [];
    await ask(selectionId, { only: { kind: 'analysis', id: analysisId } });
    expect(readerCalls.flatMap((c) => c.posts)).toHaveLength(want.size);
  });

  it('reads the posts a digest links to or quotes', async () => {
    const [a, b, c] = db.listPosts(selectionId, { stage: 'jev' });
    writerDoc = (idOf) => ({
      title: 'Harbour week',
      subtitle: '',
      summary: `Two things happened, see [the first](${a!.url}).`,
      themes: ['walls'],
      sections: [
        { id: 'what_happened', heading: 'What happened', blocks: [{ type: 'quote', text: b!.text, postId: idOf(b!.text) }] },
      ],
      notable: [{ postId: idOf(c!.text), why: 'Detailed.' }],
    });
    const write = await call<{ runId: string }>('POST', `/api/selections/${selectionId}/digests`);
    const run = await waitForRun(db, write.body.runId);
    expect(run.status, run.error ?? '').toBe('done');
    const want = [a!, b!, c!].map(keyOf).sort();
    readerCalls = [];
    const asked = await ask(selectionId, { only: { kind: 'digest', id: run.digestId! } });
    expect(readerCalls.flatMap((x) => x.posts)).toHaveLength(3);
    expect((await analysisOf(asked.analysisId)).only).toMatchObject({ kind: 'digest', id: run.digestId, name: 'Harbour week', posts: 3 });
    expect(keysOfPosts((await findingsOf(asked.analysisId)).map((f) => f.postId!)).filter((k, i, a2) => a2.indexOf(k) === i)).toEqual(want);
  });

  const formAfter = (query: string) => call<{ form: { after: { answered?: boolean } }; error?: string }>('GET', `/api/selections/${selectionId}/question-form?${query}`);

  it('says of an earlier analysis whether it has an answer, whose findings it then cites', async () => {
    const answered = await ask();
    reconciler = () => 'broken';
    const without = await ask();
    expect((await formAfter(`after=analysis:${answered.analysisId}`)).body.form.after.answered).toBe(true);
    expect((await formAfter(`after=analysis:${without.analysisId}`)).body.form.after.answered).toBe(false);
  });

  it('says why the form can’t start from what the address names', async () => {
    for (const [query, status, said] of [
      ['after=nonsense:x', 400, 'There is no such result.'],
      ['from=ana_nothing', 404, 'The analysis this form was to start from doesn’t exist any more.'],
    ] as const) {
      const res = await formAfter(query);
      expect([res.status, res.body.error], query).toEqual([status, said]);
    }
  });

  it('refuses a result of another selection and one that isn’t there', async () => {
    const { analysisId } = await ask();
    const findings = await findingsOf(analysisId);
    const other = (await choose(analysisId, { ids: [findings[0]!.id] })).body.selectionId;
    for (const only of [{ kind: 'analysis', id: analysisId }, { kind: 'analysis', id: 'ana_nothing' }, { kind: 'digest', id: 'dig_nothing' }]) {
      const res = await call<{ error: string }>('POST', `/api/selections/${only.id === analysisId ? other : selectionId}/analyses`, { question: 'q', only });
      expect(res.status, JSON.stringify(res.body)).toBe(400);
      expect(res.body.error).toContain(`That ${only.kind} `);
    }
  });
});

describe('what was made from what', () => {
  it('shows both ways, lasts when the first one is deleted, and the deletion says so', async () => {
    const { analysisId } = await ask();
    const findings = await findingsOf(analysisId);
    const chosen = (await choose(analysisId, { ids: [findings[0]!.id] })).body.selectionId;
    const next = await ask(selectionId, { only: { kind: 'analysis', id: analysisId } });

    const first = (await questionsOfProject()).find((q) => q.id === analysisId)!;
    expect(first.madeFromIt).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'selection', id: chosen }),
        expect.objectContaining({ kind: 'analysis', id: next.analysisId }),
      ]),
    );
    const row = async () => (await collections()).collections.flatMap((c) => c.selections).find((s) => s.id === chosen)!;
    expect((await row()).fromFindings).toMatchObject({ analysisId, question: 'Who is for the wall?', deleted: false });

    const list = (await call<{ list: { builtOn: { kind: string; id: string }[] }; token: string }>('GET', `/api/analyses/${analysisId}/deletion`)).body;
    expect(list.list.builtOn).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: chosen }), expect.objectContaining({ id: next.analysisId })]),
    );
    const gone = await call('DELETE', `/api/analyses/${analysisId}`, { token: list.token });
    expect(gone.status).toBe(200);

    expect((await row()).fromFindings).toMatchObject({ deleted: true, question: 'Who is for the wall?' });
    expect((await selectionOf(chosen)).snapshot?.startedFrom).toMatchObject({ recorded: { analysisId } });
    expect((await analysisOf(next.analysisId)).only).toMatchObject({ deleted: true, name: 'Who is for the wall?' });
    // Both stay usable.
    expect((await ask(chosen)).run.status).toBe('done');
    expect((await ask(selectionId, { only: { kind: 'repeat', id: next.analysisId } })).run.status).toBe('done');
  });

  it('says before a deletion when only selections chosen from findings would stay, which can’t be copied', async () => {
    const run = await waitForRun(db, (await startRun(projectId)).runId);
    const walked = run.selectionId!;
    const deletion = async (id: string) =>
      (await call<{ list: { otherSelections: number; onlyChosenStay?: true; chosenFromFindings?: true } }>('GET', `/api/selections/${id}/deletion`)).body.list;
    const { analysisId } = await ask(walked);
    expect(await deletion(walked)).not.toHaveProperty('onlyChosenStay');
    const chosen = (await choose(analysisId, { ids: [(await findingsOf(analysisId))[0]!.id] })).body.selectionId;
    expect(await deletion(walked)).toMatchObject({ otherSelections: 1, onlyChosenStay: true });
    expect(await deletion(walked)).not.toHaveProperty('chosenFromFindings');
    expect(await deletion(chosen)).toMatchObject({ otherSelections: 1, chosenFromFindings: true });
    expect(await deletion(chosen)).not.toHaveProperty('onlyChosenStay');
  });

  it('mentions what was made from a selection that is deleted, which stays', async () => {
    const { analysisId } = await ask();
    const findings = await findingsOf(analysisId);
    const first = (await choose(analysisId, { ids: [findings[0]!.id] })).body.selectionId;
    const own = await ask(first);
    const second = (await choose(own.analysisId, { ids: [(await findingsOf(own.analysisId))[0]!.id] })).body.selectionId;
    const list = (await call<{ list: { builtOn: { id: string }[] }; token: string }>('GET', `/api/selections/${first}/deletion`)).body;
    expect(list.list.builtOn.map((b) => b.id)).toEqual([second]);
    expect((await call('DELETE', `/api/selections/${first}`, { token: list.token })).status).toBe(200);
    const left = await selectionOf(second);
    expect(left.madeFromDeleted).toBe(true);
    expect((await ask(second)).run.status).toBe('done');
  });
});
