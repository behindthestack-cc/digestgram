import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from '../fixtures/bubble.js';
import type { ScopeCheckView } from '../../src/shared/scopeCheck.js';
import { fakeReader, READER } from '../helpers/fakeReader.js';
import type { NewCollectionPrefill, SelectionPrefill, WayOut } from '../../src/shared/wayOut.js';
import { MAX_NAME_LENGTH } from '../../src/shared/names.js';
import { appOf, noCheck } from '../helpers/appOf.js';

/** The way out of a bad result (#149), over the HTTP API with a fake model gateway. */

// A check now simulates its estimate and larger sample: on a busy machine that takes seconds.
vi.setConfig({ testTimeout: 60_000 });

fs.writeFileSync(
  process.env.CONFIG_PATH!,
  patchedConfig([
    ["readerModel: ''", 'readerModel: test/reader'],
    ["reconcilerModel: ''", 'reconcilerModel: test/reconciler'],
  ]),
);

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let app: FastifyInstance;
let sqlite: typeof import('../../src/server/sqlite.js');

type Ask = { state: { posts: { id: string; text: string }[] } };
type Chat = { model: string; system?: string; user: string; maxTokens?: number; reasoningEffort?: string; oneTry?: boolean };
let decides = 0;
let chats: Chat[] = [];
let criteriaAnswer: () => string;
let jevPrice = 0.02;
let chatPrice = 0.1;

const WORDS = 'harbour wall winter fisherman pier storm repair council boat tide ferry market bridge quay dredger lamp rope net crane'.split(' ');
const own = (n: number) => createHash('sha512').update(`own ${n}`).digest('hex').replace(/[0-9]/g, (d) => 'ghijklmnop'[Number(d)]!).match(/.{6}/g)!.join(' ');
const filler = (n: number) => Array.from({ length: 6 }, (_, i) => WORDS[createHash('sha256').update(`${n}.${i}`).digest()[0]! % WORDS.length]).join(' ');

/** A post: the relevance Jev gives it when the walk selects, and whether it helps to answer the question. */
interface Post {
  rel?: number;
  match?: boolean;
  from?: 'alpha' | 'beta';
  /** A word of the post, for a search to find. */
  says?: string;
}
const many = (n: number, post: Post = {}): Post[] => Array.from({ length: n }, () => post);
const LEFT: Post = { rel: 0.05 };

let worlds = 0;
function world(list: Post[]): World {
  const seed = ++worlds;
  const posts = (name: 'alpha' | 'beta') =>
    list
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => (p.from ?? 'alpha') === name)
      .map(({ p, i }) => ({ text: `${p.rel === undefined ? '' : `[rel=${p.rel}] `}${p.match ? '[match] ' : ''}Statement ${seed}-${i}: ${p.says ? `${p.says} ` : ''}${filler(seed * 1000 + i)} ${own(seed * 1000 + i)}.`, views: 1000 }));
  return {
    channels: { alpha: channel(`${seed}1`, 'alpha', 'Alpha'), beta: channel(`${seed}2`, 'beta', 'Beta') },
    similar: { alpha: ['beta'], beta: [] },
    posts: { alpha: posts('alpha'), beta: posts('beta') },
  };
}

beforeAll(async () => {
  ({ db, llm, startRun } = await loadPipeline());
  const { registerNewSelection } = await import('../../src/server/api/newSelection.js');
  const { registerQuestions } = await import('../../src/server/questions/routes.js');
  const { registerQuestionForm } = await import('../../src/server/questions/formRoutes.js');
  const { registerPrompts } = await import('../../src/server/api/prompts.js');
  const { registerScopeChecks } = await import('../../src/server/scopeCheck/routes.js');
  const { registerWayOut } = await import('../../src/server/scopeCheck/wayOutRoutes.js');
  const { registerDeletion } = await import('../../src/server/api/deletion.js');
  app = appOf(registerNewSelection, registerQuestions(noCheck), registerQuestionForm, registerPrompts, registerScopeChecks, registerWayOut, registerDeletion);
  sqlite = await import('../../src/server/sqlite.js');
  (await import('../../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  vi.spyOn(llm, 'listModels').mockImplementation(async () => ({
    chat: ['test/reader', 'test/reconciler', READER].map((id) => ({ id, name: id, contextLength: 100_000, promptPrice: chatPrice, completionPrice: 4 * chatPrice, description: '' })),
    decisions: [{ id: 'typesafe/jev-1.14', name: 'jev', contextLength: 100_000, promptPrice: jevPrice, completionPrice: 0, description: '' }],
  }));
  fakeReader(llm);
  const walking = vi.mocked(llm.decide).getMockImplementation()!;
  vi.mocked(llm.decide).mockImplementation(async (opts: any) => {
    decides++;
    if (!Object.keys(opts.questions).some((k) => k.startsWith('help_'))) return walking(opts);
    const answers = Object.fromEntries((opts as Ask).state.posts.map((p) => [`help_${p.id}`, { type: 'noul', noul: p.text.includes('[match]') ? 0.9 : 0.1 }]));
    return { answers, model: 'typesafe/jev-1.14', usage: { inputTokens: 400, outputTokens: 10, costUsd: 0.0001 } };
  });
  const chatting = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts: any) => {
    if (opts.system?.startsWith('You suggest search words')) return { model: opts.model, text: '{"words":[]}', usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.0001 } };
    if (!opts.system?.startsWith('You write selection criteria')) return chatting(opts);
    chats.push(opts);
    return { model: opts.model, text: criteriaAnswer(), usage: { inputTokens: 500, outputTokens: 100, costUsd: 0.0004 } };
  });
});

beforeEach(() => {
  chats = [];
  jevPrice = 0.02;
  chatPrice = 0.1;
});

const call = async <T>(method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T & { error?: string } };
};
const got = async <T>(method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => {
  const res = await call<T>(method, url, payload);
  expect(res.status, `${url} ${JSON.stringify(res.body)}`).toBeLessThan(300);
  return res.body;
};

const deleteSelection = async (id: string) => {
  const { token } = await got<{ token: string }>('GET', `/api/selections/${id}/deletion`);
  await got('DELETE', `/api/selections/${id}`, { token });
};

let projects = 0;
async function walked(posts: Post[], criteria: { topicStatement: string; coverage: string[]; filterRules: string[] } = { topicStatement: 'harbour life', coverage: ['walls'], filterRules: [] }) {
  setWorld(world(posts));
  const seed = db.createProject({
    name: `Way ${++projects}`,
    brief: { description: 'd', answers: [], keywords: [], sections: ['What happened'], sourceNote: '', ...criteria },
    seeds: [{ tgId: `${worlds}1`, username: 'alpha', title: 'Alpha', participants: 50_000 }],
    settings: { depth: 1, lookbackHours: 720, postsPerChannel: 2000, maxChannelsTotal: 5, maxSimilarPerChannel: 5, language: 'en' },
  });
  const run = await waitForRun(db, (await startRun(seed.id)).runId, 120_000);
  expect(run.status, run.error ?? '').toBe('done');
  return { selectionId: run.selectionId!, projectId: seed.id };
}

const QUESTION = { question: 'Who speaks about the wall?', columns: [{ name: 'Who', description: 'Who speaks', type: 'text', values: [] }] };

async function checked(selectionId: string, body: object = {}) {
  const res = await got<{ runId: string; checkId: string }>('POST', `/api/selections/${selectionId}/scope-checks`, { ...QUESTION, ...body });
  const run = await waitForRun(db, res.runId);
  expect(run.status, run.error ?? '').toBe('done');
  const check = (await got<{ check: ScopeCheckView }>('GET', `/api/scope-checks/${res.checkId}`)).check;
  return { checkId: res.checkId, check };
}

const wayOut = async (checkId: string) => (await got<{ wayOut: WayOut }>('GET', `/api/scope-checks/${checkId}/way-out`)).wayOut;
const prefill = async <T = SelectionPrefill>(checkId: string) => (await got<{ prefill: T }>('GET', `/api/scope-checks/${checkId}/prefill`)).prefill;

/** Every row of every table, to see that nothing was saved. */
const everything = () => {
  const d = sqlite.getDb();
  const tables = d.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'run_posts'").all().map((r: any) => r.name as string);
  return JSON.stringify(tables.map((t) => [t, d.prepare(`SELECT * FROM "${t}"`).all()]));
};

describe('a question that fits a small selection', () => {
  it('has no way out, and no sentence', async () => {
    const { selectionId } = await walked([...many(36, { match: true }), ...many(4), ...many(38, LEFT), ...many(2, { ...LEFT, match: true })]);
    const { checkId, check } = await checked(selectionId);
    expect(check.measurement.results).toEqual(['fits']);
    expect(await wayOut(checkId)).toMatchObject({ way: null, quiet: false, sentence: null });
  });
});

describe('a selection made for something else', () => {
  let selectionId: string;
  let checkId: string;
  beforeAll(async () => {
    ({ selectionId } = await walked([...many(10, { match: true }), ...many(30), ...many(40, { ...LEFT, match: true }), ...many(10, LEFT)]));
    ({ checkId } = await checked(selectionId));
  });

  it('gets a wider selection, and opening it asks and saves nothing', async () => {
    expect(await wayOut(checkId)).toMatchObject({ way: 'wider', quiet: false, selectionId });
    const before = everything();
    const asked = decides;
    const filled = await prefill(checkId);
    expect(filled).toMatchObject({ way: 'wider', selectionId, apply: false, question: QUESTION.question, added: [QUESTION.question] });
    expect(filled.settings.criteria).toEqual({ topicStatement: 'harbour life', coverage: ['walls', QUESTION.question], filterRules: [] });
    expect(filled.suggest!.costUsd).toBeGreaterThan(0);
    expect(filled.suggest!.tokens).toBeUndefined();
    const { switchChatModels } = await import('../../src/server/appSettings.js');
    switchChatModels(true);
    const onClaude = (await prefill(checkId)).suggest!;
    switchChatModels(false);
    // At least Claude Code’s own tokens of the one request.
    expect(onClaude.costUsd).toBe(0);
    expect(onClaude.tokens).toBeGreaterThan(600);
    // The form of a new selection, with its own preview and cost.
    const { preview } = await got<{ preview: { ask: { posts: number; costUsd: number } } }>('POST', `/api/selections/${selectionId}/preview`, filled.settings);
    expect(preview.ask.posts).toBeGreaterThan(0);
    expect(preview.ask.costUsd).toBeGreaterThan(0);
    expect(decides).toBe(asked);
    expect(chats).toHaveLength(0);
    expect(everything()).toBe(before);
  });

  it('has none while the check or the selection isn’t done', async () => {
    const d = sqlite.getDb();
    try {
      d.prepare("UPDATE scope_checks SET status = 'failed' WHERE id = ?").run(checkId);
      expect((await wayOut(checkId)).way).toBeNull();
      d.prepare("UPDATE scope_checks SET status = 'done' WHERE id = ?").run(checkId);
      d.prepare("UPDATE selections SET status = 'being_made' WHERE id = ?").run(selectionId);
      expect((await wayOut(checkId)).way).toBeNull();
    } finally {
      d.prepare("UPDATE scope_checks SET status = 'done' WHERE id = ?").run(checkId);
      d.prepare("UPDATE selections SET status = 'finished' WHERE id = ?").run(selectionId);
    }
    expect((await wayOut(checkId)).way).toBe('wider');
  });

  it('fills the form with the model the selection was judged by', async () => {
    const d = sqlite.getDb();
    const was = d.prepare('SELECT snapshot FROM selections WHERE id = ?').get(selectionId) as { snapshot: string };
    d.prepare(`UPDATE selections SET snapshot = json_set(snapshot, '$.jev.model', json('{"origin":"recorded","recorded":"typesafe/jev-0.9"}')) WHERE id = ?`).run(selectionId);
    try {
      expect((await prefill(checkId)).settings.model).toBe('typesafe/jev-0.9');
    } finally {
      d.prepare('UPDATE selections SET snapshot = ? WHERE id = ?').run(was.snapshot, selectionId);
    }
  });

  it('says that the cost of a suggestion isn’t known where the reader has no price', async () => {
    chatPrice = 0;
    expect((await prefill(checkId)).suggest).toEqual({ costUsd: null });
  });

  it('gets lower thresholds instead when the question is the selection’s own criteria', async () => {
    sqlite.getDb().prepare("UPDATE scope_checks SET about = 'criteria' WHERE id = ?").run(checkId);
    expect((await wayOut(checkId)).way).toBe('thresholds');
    sqlite.getDb().prepare("UPDATE scope_checks SET about = 'question' WHERE id = ?").run(checkId);
  });

  it('asks a model for the criteria only when asked to, keeping the old lines', async () => {
    criteriaAnswer = () => JSON.stringify({ topicStatement: 'ignored', coverage: ['who speaks about the sea wall'] });
    const before = everything();
    const res = await got<{ suggestion: { criteria: { coverage: string[]; topicStatement: string }; added: string[]; costUsd: number; note: string | null } }>('POST', `/api/scope-checks/${checkId}/criteria`);
    expect(res.suggestion).toMatchObject({ added: ['who speaks about the sea wall'], note: null, costUsd: 0.0004 });
    expect(res.suggestion.criteria).toMatchObject({ topicStatement: 'harbour life', coverage: ['walls', 'who speaks about the sea wall'] });
    expect(chats).toHaveLength(1);
    expect(chats[0]).toMatchObject({ model: 'test/reader', reasoningEffort: 'low' });
    expect(chats[0]!.maxTokens).toBeLessThanOrEqual(2000);
    const sent = JSON.parse(chats[0]!.user) as Record<string, unknown>;
    expect(sent).toMatchObject({ question: QUESTION.question, columns: ['Who speaks'], criteria: { topicStatement: 'harbour life', coverage: ['walls'] } });
    expect(everything()).toBe(before);
  });

  it('takes a line of the answer as one line without unseen characters, and no more lines than were asked for', async () => {
    criteriaAnswer = () => JSON.stringify({ coverage: ['who\nspeaks \u202eabout\u200b the wall', '\u200b', ...Array.from({ length: 20 }, (_, i) => `subject ${i}`)] });
    const { suggestion } = await got<{ suggestion: { criteria: { coverage: string[] }; added: string[] } }>('POST', `/api/scope-checks/${checkId}/criteria`);
    expect(suggestion.added).toEqual(['who speaks about the wall', 'subject 0', 'subject 1', 'subject 2', 'subject 3']);
    expect(suggestion.criteria.coverage).toEqual(['walls', ...suggestion.added]);
  });

  it.each([
    ['is no JSON', 'Sorry, no.'],
    ['adds nothing', JSON.stringify({ coverage: [] })],
    ['only repeats the old lines', JSON.stringify({ coverage: ['walls'] })],
    ['is too long for the form', JSON.stringify({ coverage: ['x'.repeat(3000)] })],
  ])('falls back to the old criteria and the question when the answer %s', async (_what, answer) => {
    criteriaAnswer = () => answer;
    const { suggestion } = await got<{ suggestion: { criteria: { coverage: string[] }; note: string } }>('POST', `/api/scope-checks/${checkId}/criteria`);
    expect(suggestion.criteria.coverage).toEqual(['walls', QUESTION.question]);
    expect(suggestion.note).toContain('your question');
  });

  it('takes no answer in another script than criteria in Latin letters, and says what it did instead', async () => {
    criteriaAnswer = () => JSON.stringify({ coverage: ['кто говорит о стене'] });
    const { suggestion } = await got<{ suggestion: { note: string } }>('POST', `/api/scope-checks/${checkId}/criteria`);
    expect(suggestion.note).toContain('your question was added to the old criteria as one more line');
  });

  it('gives the old criteria and the question, and what it was charged, where the model can’t be asked', async () => {
    const { LlmError } = await import('../../src/server/llm.js');
    const { withPaidUsage } = await import('../../src/server/usage.js');
    criteriaAnswer = () => {
      throw withPaidUsage(new LlmError('the model is down'), { inputTokens: 500, outputTokens: 0, costUsd: 0.0003 });
    };
    const { suggestion } = await got<{ suggestion: { criteria: { coverage: string[] }; note: string; costUsd: number } }>('POST', `/api/scope-checks/${checkId}/criteria`);
    expect(suggestion).toMatchObject({ costUsd: 0.0003, criteria: { coverage: ['walls', QUESTION.question] } });
    expect(suggestion.note).toContain('couldn’t be asked (the model is down)');
  });

  it('remembers what the new selection was made for and asks the same question of it', async () => {
    const asked = await got<{ analysisId: string; runId: string }>('POST', `/api/selections/${selectionId}/analyses`, {
      ...QUESTION,
      language: 'de',
      models: { reader: 'test/reconciler' },
    });
    await waitForRun(db, asked.runId);
    const filled = await prefill(checkId);
    const made = await got<{ runId: string; selectionId: string }>('POST', `/api/selections/${selectionId}/selections`, { ...filled.settings, madeFor: { checkId } });
    await waitForRun(db, made.runId);
    const { madeFor } = await got<{ madeFor: { question: string } }>('GET', `/api/selections/${made.selectionId}/made-for`);
    expect(madeFor.question).toBe(QUESTION.question);
    const { form } = await got<{ form: { from: Record<string, unknown> } }>('GET', `/api/selections/${made.selectionId}/question-form?made=1`);
    expect(form.from).toMatchObject({ question: QUESTION.question, columns: QUESTION.columns, language: 'de', models: { reader: 'test/reconciler' } });
  });

  it('takes the language and models the form had when the question wasn’t asked yet', async () => {
    const { selectionId: other } = await walked([...many(10, { match: true }), ...many(30), ...many(40, { ...LEFT, match: true })]);
    const check = await checked(other);
    const filled = await prefill(check.checkId);
    const made = await got<{ runId: string; selectionId: string }>('POST', `/api/selections/${other}/selections`, {
      ...filled.settings,
      madeFor: { checkId: check.checkId, language: 'fr', models: { reader: 'test/reconciler' } },
    });
    await waitForRun(db, made.runId);
    const { form } = await got<{ form: { from: Record<string, unknown> } }>('GET', `/api/selections/${made.selectionId}/question-form?made=1`);
    expect(form.from).toMatchObject({ question: QUESTION.question, columns: QUESTION.columns, language: 'fr', models: { reader: 'test/reconciler', reconciler: 'test/reconciler' } });
  });

  it('is asked from the prompt the question was asked from, as “Ask again” is', async () => {
    const { selectionId: other } = await walked([...many(10, { match: true }), ...many(30), ...many(40, { ...LEFT, match: true })]);
    const { checkId: check } = await checked(other);
    const prompt = await got<{ prompt: { id: string } }>('POST', '/api/prompts', { name: 'Who speaks', values: QUESTION });
    const asked = await got<{ analysisId: string; runId: string }>('POST', `/api/selections/${other}/analyses`, { ...QUESTION, language: 'de', models: { reader: 'test/reconciler' }, basedOn: { prompt: prompt.prompt.id } });
    await waitForRun(db, asked.runId);
    const made = await got<{ runId: string; selectionId: string }>('POST', `/api/selections/${other}/selections`, { ...(await prefill(check)).settings, madeFor: { checkId: check } });
    await waitForRun(db, made.runId);
    const form = async () => (await got<{ form: { from: Record<string, unknown> } }>('GET', `/api/selections/${made.selectionId}/question-form?made=1`)).form.from;
    expect(await form()).toMatchObject({ analysis: asked.analysisId, prompt: { name: 'Who speaks' } });
    // The same question on the new selection has the same snapshot, but for what the prompt was changed by.
    const again = await got<{ analysisId: string; runId: string }>('POST', `/api/selections/${made.selectionId}/analyses`, { ...QUESTION, language: 'de', models: { reader: 'test/reconciler' }, basedOn: { analysis: asked.analysisId } });
    await waitForRun(db, again.runId);
    const { analysisSnapshotJson } = await import('../../src/server/db/questions.js');
    expect(JSON.parse(analysisSnapshotJson(again.analysisId)!)).toEqual(JSON.parse(analysisSnapshotJson(asked.analysisId)!));
    // What was asked is still known when the selection it was asked of is deleted.
    await deleteSelection(other);
    expect(await form()).toMatchObject({ question: QUESTION.question, columns: QUESTION.columns, language: 'de', models: { reader: 'test/reconciler' } });
    // And nothing is left of it when the new selection goes too.
    await deleteSelection(made.selectionId);
    expect(sqlite.getDb().prepare('SELECT count(*) AS n FROM selection_made_for WHERE selection_id = ?').get(made.selectionId)).toEqual({ n: 0 });
  });

  it('says nothing about a selection that was made otherwise', async () => {
    expect((await got<{ madeFor: unknown }>('GET', `/api/selections/${selectionId}/made-for`)).madeFor).toBeNull();
  });
});

describe('a question in another language than the old criteria', () => {
  const criteria = { topicStatement: 'Жизнь в порту', coverage: ['стены'], filterRules: [] };
  let checkId: string;
  beforeAll(async () => {
    const { selectionId } = await walked([...many(10, { match: true }), ...many(30), ...many(40, { ...LEFT, match: true })], criteria);
    ({ checkId } = await checked(selectionId, { question: 'چه کسی درباره دیوار حرف می‌زند؟' }));
  });

  it('gives criteria in the language of the old ones', async () => {
    criteriaAnswer = () => JSON.stringify({ coverage: ['кто говорит о стене'] });
    const { suggestion } = await got<{ suggestion: { criteria: { coverage: string[] }; note: string | null } }>('POST', `/api/scope-checks/${checkId}/criteria`);
    expect(chats[0]!.system).toContain('in the language of the old criteria');
    expect(suggestion.criteria.coverage).toEqual(['стены', 'кто говорит о стене']);
    expect(suggestion.note).toBeNull();
  });

  it('doesn’t take an answer written in the question’s script', async () => {
    criteriaAnswer = () => JSON.stringify({ coverage: ['چه کسی درباره دیوار حرف می‌زند'] });
    const { suggestion } = await got<{ suggestion: { note: string | null } }>('POST', `/api/scope-checks/${checkId}/criteria`);
    expect(suggestion.note).not.toBeNull();
  });
});

describe('a selection whose own criteria it missed', () => {
  it('gets thresholds that let in the posts that were found, on the stored answers', async () => {
    const { selectionId } = await walked([...many(10, { match: true }), ...many(30), ...many(20, { rel: 0.42, match: true }), ...many(20, { rel: 0.32, match: true }), ...many(20, LEFT)]);
    const { checkId } = await checked(selectionId);
    sqlite.getDb().prepare("UPDATE scope_checks SET about = 'criteria' WHERE id = ?").run(checkId);
    const filled = await prefill(checkId);
    expect(filled.way).toBe('thresholds');
    expect(filled.settings.relevanceThreshold).toBe(0.3);
    expect(filled.suggest).toBeNull();
    // They are the selection's own, known ones: the form takes them as what was typed.
    expect(filled.apply).toBe(false);
    // Criteria are no matter of thresholds: nothing is asked of a model, whatever the page posts.
    expect((await call('POST', `/api/scope-checks/${checkId}/criteria`)).status).toBe(404);
    expect(chats).toEqual([]);
    const { preview } = await got<{ preview: { ask: unknown; added: number } }>('POST', `/api/selections/${selectionId}/preview`, filled.settings);
    expect(preview.ask).toBeNull();
    expect(preview.added).toBeGreaterThanOrEqual(32);
  });
});

describe('a collection with too little on the question', () => {
  it('gets a new walk with the question as its topic and the channels with the most matching posts as seeds', async () => {
    const { selectionId } = await walked([...many(3, { match: true }), ...many(30), ...many(2, { ...LEFT, match: true, from: 'beta' }), ...many(30, { from: 'beta' })]);
    const { checkId, check } = await checked(selectionId);
    expect(check.measurement.results).toEqual(['too_little']);
    expect((await wayOut(checkId)).way).toBe('collection');
    const before = everything();
    const asked = decides;
    const filled = await prefill<NewCollectionPrefill>(checkId);
    expect(filled).toMatchObject({ way: 'collection', question: QUESTION.question, topicStatement: QUESTION.question });
    expect(filled.seeds.map((s) => [s.username, s.matching])).toEqual([['alpha', 3], ['beta', 2]]);
    expect(decides).toBe(asked);
    expect(everything()).toBe(before);
  });
});

describe('a question that fits, about a few posts of a large selection', () => {
  let selectionId: string;
  let checkId: string;
  beforeAll(async () => {
    ({ selectionId } = await walked([...many(40, { match: true }), ...many(660), ...many(20, LEFT)]));
    ({ checkId } = await checked(selectionId, { selected: 700, leftOut: 20 }));
  });

  it('says that a narrower selection would cost less, with the number of posts that seem to be about it', async () => {
    expect(await wayOut(checkId)).toMatchObject({
      way: 'narrower',
      quiet: false,
      sentence: 'It fits, but only about 40 of its 696 posts seem to be about your question. A narrower selection would cost less.',
    });
    const filled = await prefill(checkId);
    expect(filled.settings.criteria).toEqual({ topicStatement: QUESTION.question, coverage: [], filterRules: [] });
  });

  it('says nothing where asking Jev again would cost more than the question', async () => {
    jevPrice = 1000;
    expect(await wayOut(checkId)).toMatchObject({ way: null, sentence: null });
  });

  it('takes a model’s topic and subjects for the narrower selection, without the old rules', async () => {
    const d = sqlite.getDb();
    const was = d.prepare('SELECT snapshot FROM selections WHERE id = ?').get(selectionId) as { snapshot: string };
    d.prepare(`UPDATE selections SET snapshot = json_set(snapshot, '$.criteria.filterRules', json('{"origin":"recorded","recorded":["no adverts"]}')) WHERE id = ?`).run(selectionId);
    try {
      criteriaAnswer = () => JSON.stringify({ topicStatement: 'the harbour wall', coverage: ['who speaks of it'] });
      const { suggestion } = await got<{ suggestion: { criteria: object; added: string[]; note: string | null } }>('POST', `/api/scope-checks/${checkId}/criteria`);
      expect(suggestion).toMatchObject({ note: null, added: ['the harbour wall', 'who speaks of it'] });
      expect(suggestion.criteria).toEqual({ topicStatement: 'the harbour wall', coverage: ['who speaks of it'], filterRules: [] });
    } finally {
      d.prepare('UPDATE selections SET snapshot = ? WHERE id = ?').run(was.snapshot, selectionId);
    }
  });

  it('says nothing where the question can’t be asked as it is, with two columns of one name', async () => {
    const columns = ['Who', 'who'].map((name) => ({ name, description: `${name} speaks of it`, type: 'text', values: [] }));
    const twice = await checked(selectionId, { selected: 700, leftOut: 20, columns });
    expect(twice.check.measurement.results).toEqual(['fits']);
    expect(await wayOut(twice.checkId)).toMatchObject({ way: null, sentence: null });
  });

  // The last one here: it deletes the selection.
  it('says nothing when the selection is deleted while the question is priced', async () => {
    const { deletePart, deletionOf } = await import('../../src/server/db/deletion.js');
    const draw = await import('../../src/server/questions/draw.js');
    const { drawing } = draw;
    // The posts of a trial are drawn last, when all else of the price is worked out.
    const work = vi.spyOn(draw, 'drawing').mockImplementationOnce((...of) => {
      expect(deletePart('selection', selectionId, deletionOf('selection', selectionId)!.token).ok).toBe(true);
      return drawing(...of);
    });
    const res = await wayOut(checkId);
    expect(work).toHaveBeenCalledTimes(1);
    work.mockRestore();
    expect(res).toMatchObject({ way: null, sentence: null });
  });
});

describe('a check that isn’t sure', () => {
  it('offers the way out of the worse result quietly', async () => {
    const { selectionId } = await walked([...many(30, { match: true }), ...many(20), ...many(30, { ...LEFT, match: true }), ...many(90, LEFT)]);
    const { checkId, check } = await checked(selectionId, { selected: 20, leftOut: 30, seed: 7 });
    expect(check.measurement.results.length).toBeGreaterThan(1);
    expect(await wayOut(checkId)).toMatchObject({ way: 'wider', quiet: true });
  });
});

describe('a way out of a check that is gone', () => {
  it('isn’t found, and breaks nothing', async () => {
    expect((await call('GET', '/api/scope-checks/chk_nothing/way-out')).status).toBe(404);
    expect((await call('GET', '/api/scope-checks/chk_nothing/prefill')).status).toBe(404);
  });
});

describe('a selection that doesn’t say what it was made with', () => {
  // As the selections made before the thresholds were recorded: made with 0.55 and 0.35, while the form takes the
  // config's, which may be lower than what the posts were judged with.
  it('gets thresholds worked out from its stored verdicts, and they are applied', async () => {
    const { selectionId } = await walked([...many(10, { match: true }), ...many(30), ...many(30, { rel: 0.32, match: true }), ...many(10, LEFT)]);
    sqlite.getDb().prepare('UPDATE selections SET snapshot = NULL WHERE id = ?').run(selectionId);
    const config = (await import('../../src/server/config.js')).getConfig();
    const said = config.selection;
    config.selection = { relevanceThreshold: 0.3, minSignal: 0.15 };
    try {
      const { checkId } = await checked(selectionId);
      sqlite.getDb().prepare("UPDATE scope_checks SET about = 'criteria' WHERE id = ?").run(checkId);
      const filled = await prefill(checkId);
      expect(filled).toMatchObject({ way: 'thresholds', apply: true, settings: { relevanceThreshold: 0.3, minSignal: 0.75 } });
      const { preview } = await got<{ preview: { posts: { kept: number }; added: number; removed: number } }>('POST', `/api/selections/${selectionId}/preview`, {
        ...filled.settings,
        apply: filled.apply,
      });
      // As many come in as the form says (a near-duplicate of the invented world aside, the page and the preview agree).
      const [, letIn] = /let in (\d+) of the/.exec(filled.note!)!;
      expect(Number(letIn)).toBeGreaterThanOrEqual(28);
      expect(preview).toMatchObject({ added: Number(letIn), removed: 0 });
      // Values that equal the config's are applied too, and the name says them.
      const config = { relevanceThreshold: 0.3, minSignal: 0.15, dropKinds: filled.settings.dropKinds };
      const same = await got<{ preview: { added: number; madeName: string } }>('POST', `/api/selections/${selectionId}/preview`, { ...config, apply: true });
      expect(same.preview.added).toBeGreaterThanOrEqual(28);
      expect(same.preview.madeName).toBe('Relevance from 0.30, Signal from 0.15');
    } finally {
      config.selection = said;
    }
  });
});

describe('a selection that misses the criteria and has no left-out post that seems to match', () => {
  it('has no way out, and says in the form why no thresholds can be worked out', async () => {
    const { selectionId } = await walked([...many(40, { match: true }), ...many(40), ...many(30, LEFT)]);
    const { checkId } = await checked(selectionId);
    // A check that isn't sure can still think the selection poor although no post was found outside it.
    sqlite.getDb().prepare("UPDATE scope_checks SET about = 'criteria', result_json = json_set(result_json, '$.results', json('[\"fits\",\"other\"]')) WHERE id = ?").run(checkId);
    expect(await wayOut(checkId)).toMatchObject({ way: null, quiet: false, sentence: null });
    expect((await prefill(checkId)).note).toBe('No left-out post seems to match, so no thresholds can be worked out.');
  });
});

describe('a selection whose left-out posts no thresholds let in', () => {
  it('says why, for each kind of post that stays out', async () => {
    const { selectionId } = await walked([...many(10, { match: true }), ...many(30), ...many(30, { rel: 0.32, match: true }), ...many(20, LEFT)]);
    const { checkId } = await checked(selectionId);
    const d = sqlite.getDb();
    d.prepare("UPDATE scope_checks SET about = 'criteria' WHERE id = ?").run(checkId);
    const left = d.prepare("SELECT post_id AS id FROM selection_posts WHERE selection_id = ? AND json_extract(jev_json, '$.relevance') = 0.32 ORDER BY post_id").all(selectionId) as { id: number }[];
    const set = (from: number, to: number, path: string, value: string) =>
      left.slice(from, to).forEach(({ id }) => d.prepare(`UPDATE selection_posts SET jev_json = json_set(jev_json, ?, ?) WHERE selection_id = ? AND post_id = ?`).run(path, value, selectionId, id));
    set(0, 8, '$.kind', 'promotion');
    set(8, 14, '$.kind', 'off_topic');
    set(14, 18, '$.reason', 'jev_error');
    const { note, apply } = await prefill(checkId);
    expect(note).toMatch(/8 are kept out as promotions.*6 are kept out as off topic.*4 got no answer from Jev/);
    expect(apply).toBe(false);
  });
});

describe('a selection that doesn’t say which kinds of post it dropped', () => {
  it('keeps the kinds that it kept a post of', async () => {
    const { selectionId } = await walked([...many(10, { match: true }), ...many(30), ...many(30, { rel: 0.32, match: true }), ...many(10, LEFT)]);
    const d = sqlite.getDb();
    d.prepare('UPDATE selections SET snapshot = NULL WHERE id = ?').run(selectionId);
    d.prepare("UPDATE selection_posts SET jev_json = json_set(jev_json, '$.kind', 'promotion') WHERE post_id = (SELECT min(post_id) FROM selection_posts WHERE selection_id = ? AND json_extract(jev_json, '$.keep'))  AND selection_id = ?").run(selectionId, selectionId);
    const { checkId } = await checked(selectionId);
    d.prepare("UPDATE scope_checks SET about = 'criteria' WHERE id = ?").run(checkId);
    expect((await prefill(checkId)).settings.dropKinds).toEqual(['off_topic']);
  });
});

describe('a new collection for a question', () => {
  it('takes as seeds the channels that can be walked, the same ones first by title, under a name that fits', async () => {
    const { selectionId } = await walked([...many(2, { match: true }), ...many(30), ...many(2, { ...LEFT, match: true, from: 'beta' }), ...many(30, { from: 'beta' })]);
    const { checkId, check } = await checked(selectionId);
    expect(check.measurement.results).toEqual(['too_little']);
    const d = sqlite.getDb();
    const { collectionId } = db.selectionRecord(selectionId)!;
    const rename = (from: string, title: string, username: string | null) => d.prepare('UPDATE collection_channels SET title = ?, username = ? WHERE collection_id = ? AND title = ?').run(title, username, collectionId, from);
    const seeds = async () => (await prefill<NewCollectionPrefill>(checkId)).seeds.map((s) => s.title);
    rename('Beta', 'Aft', 'beta');
    expect(await seeds()).toEqual(['Aft', 'Alpha']);
    rename('Aft', 'Aft', null);
    expect(await seeds()).toEqual(['Alpha']);
    d.prepare('UPDATE scope_checks SET question = ? WHERE id = ?').run(`Who ${'speaks '.repeat(60)}`, checkId);
    const filled = await prefill<NewCollectionPrefill>(checkId);
    expect(filled.name.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
    expect(filled.topicStatement.length).toBeGreaterThan(MAX_NAME_LENGTH);
  });
});

describe('the words of a check’s search', () => {
  it('go with the request for criteria where they found a post that matches, and no other', async () => {
    const { selectionId } = await walked([...many(10, { match: true }), ...many(30), ...many(20, { ...LEFT, match: true, says: 'kestrel' }), ...many(20, { ...LEFT, match: true }), ...many(10, { ...LEFT, says: 'heron' })]);
    const { checkId } = await checked(selectionId, { words: ['kestrel', 'heron'] });
    criteriaAnswer = () => JSON.stringify({ coverage: ['who speaks about the sea wall'] });
    await got('POST', `/api/scope-checks/${checkId}/criteria`);
    expect(JSON.parse(chats[0]!.user)).toMatchObject({ words: ['kestrel'] });
  });
});

describe('a new collection from many channels', () => {
  it('suggests at most ten of them as seeds', async () => {
    const names = Array.from({ length: 12 }, (_, i) => `gull${i}`);
    const posts = (name: string, n: number) => ({ text: `${n < 1 ? '[match] ' : ''}Statement ${name}-${n}: ${own(n + 7000 + names.indexOf(name) * 100)}.`, views: 1000 });
    setWorld({
      channels: Object.fromEntries(names.map((name, i) => [name, channel(`90${i}`, name, `Gull ${i}`)])),
      similar: Object.fromEntries(names.map((name, i) => [name, i === 0 ? names.slice(1) : []])),
      posts: Object.fromEntries(names.map((name) => [name, Array.from({ length: 4 }, (_, n) => posts(name, n))])),
    });
    const project = db.createProject({
      name: 'Gulls',
      brief: { description: 'd', answers: [], keywords: [], sections: ['What happened'], sourceNote: '', topicStatement: 'harbour life', coverage: ['walls'], filterRules: [] },
      seeds: [{ tgId: '900', username: 'gull0', title: 'Gull 0', participants: 50_000 }],
      settings: { depth: 1, lookbackHours: 720, postsPerChannel: 2000, maxChannelsTotal: 20, maxSimilarPerChannel: 20, language: 'en' },
    });
    const run = await waitForRun(db, (await startRun(project.id)).runId, 120_000);
    expect(run.status, run.error ?? '').toBe('done');
    const { checkId } = await checked(run.selectionId!);
    expect((await wayOut(checkId)).way).toBe('collection');
    expect((await prefill<NewCollectionPrefill>(checkId)).seeds).toHaveLength(10);
  });
});

// Last in the file: each walked selection changes the invented posts of the ones after it.
describe('what is kept of the check a selection was made from', () => {
  it('keeps nothing of a check of another selection', async () => {
    const { selectionId: other } = await walked([...many(10, { match: true }), ...many(30), ...many(40, { ...LEFT, match: true })]);
    const { checkId: check } = await checked(other);
    const { settings } = await prefill(check);
    const { selectionId } = await walked(many(30));
    const made = await got<{ runId: string; selectionId: string }>('POST', `/api/selections/${selectionId}/selections`, { ...settings, madeFor: { checkId: check } });
    await waitForRun(db, made.runId);
    expect((await got<{ madeFor: unknown }>('GET', `/api/selections/${made.selectionId}/made-for`)).madeFor).toBeNull();
  });

  it('names no other question of the posts where the check used the one that was asked', async () => {
    const { selectionId: other } = await walked([...many(10, { match: true }), ...many(30), ...many(40, { ...LEFT, match: true })]);
    const { checkId: check } = await checked(other);
    const made = await got<{ runId: string; selectionId: string }>('POST', `/api/selections/${other}/selections`, { ...(await prefill(check)).settings, madeFor: { checkId: check } });
    await waitForRun(db, made.runId);
    const { madeFor } = await got<{ madeFor: object }>('GET', `/api/selections/${made.selectionId}/made-for`);
    expect(madeFor).not.toHaveProperty('postQuestion');
  });
});

describe('the note on thresholds that would let too few in', () => {
  it.each([
    ['promotions', 'promotion', 'as promotions'],
    ['off topic', 'off_topic', 'as off topic'],
  ])('names no other reason where all found posts are kept out as %s', async (_what, kind, words) => {
    const { selectionId } = await walked([...many(10, { match: true }), ...many(30), ...many(30, { rel: 0.32, match: true }), ...many(10, LEFT)]);
    const { checkId } = await checked(selectionId);
    const d = sqlite.getDb();
    d.prepare("UPDATE scope_checks SET about = 'criteria' WHERE id = ?").run(checkId);
    d.prepare("UPDATE selection_posts SET jev_json = json_set(jev_json, '$.kind', ?) WHERE selection_id = ? AND json_extract(jev_json, '$.relevance') = 0.32").run(kind, selectionId);
    const { note } = await prefill(checkId);
    expect(note).toContain(words);
    expect(note).not.toMatch(/\b0 |got no answer/);
  });
});
