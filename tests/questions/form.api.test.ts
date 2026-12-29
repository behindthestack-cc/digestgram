import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from '../fixtures/bubble.js';
import type { ColumnSuggestion, QuestionEstimate, QuestionFormData } from '../../src/shared/questionForm.js';
import { wholeWords } from '../helpers/wholeWords.js';
import { appOf, noCheck } from '../helpers/appOf.js';
import { MAX_PART_CHARS } from '../../src/shared/questionForm.js';

/**
 * The form of a question (#107): what it starts from, what it costs before it starts and the
 * suggested columns. The main seam is the HTTP API with a fake model gateway.
 */

fs.writeFileSync(
  process.env.CONFIG_PATH!,
  patchedConfig([
    ["readerModel: ''", 'readerModel: test/reader'],
    ['maxConcurrency: 4', 'maxConcurrency: 3'],
    ['plannerModel: minimax/minimax-m4', 'plannerModel: test/planner'],
    ["reconcilerModel: ''", 'reconcilerModel: test/reconciler'],
  ]),
);

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let app: FastifyInstance;

// Dollars per million tokens.
const PRICE = { prompt: 0.1, completion: 0.4 };

/** The fake counts tokens in a way of its own: by words, whose pieces are shorter in Cyrillic and in Arabic script. */
const counted = (s: string) =>
  (s.match(/\p{L}+|\p{N}{1,3}|[^\p{L}\p{N}\s]/gu) ?? []).reduce((n, word) => {
    const piece = /\p{Script=Arabic}/u.test(word) ? 1.7 : /\p{Script=Cyrillic}/u.test(word) ? 2.7 : 4.5;
    return n + Math.ceil(word.length / piece);
  }, 0);

interface Call {
  model: string;
  system: string;
  user: string;
}
let calls: Call[] = [];
/** The effort each reader was asked with. */
let efforts: unknown[] = [];
let suggestion: unknown = { columns: [] };
let failWriting = false;

const SCRIPTS = {
  english: 'The pier was closed again last night and the fishermen say that the old harbour wall will not survive the winter but the port promises repairs',
  russian: 'Причал вечером снова закрыли и рыбаки говорят что старая стена гавани не выдержит зиму а порт обещает ремонт весной',
  persian: 'اسکله دیشب دوباره بسته شد و ماهیگیران می گویند دیوار قدیمی بندر زمستان را تاب نمی آورد اما بندر قول تعمیر داده است',
  arabic: 'أغلق الرصيف مساء أمس مرة أخرى ويقول الصيادون إن جدار الميناء القديم لن يصمد في الشتاء لكن الميناء يعد بالإصلاح',
};
/** Words of a text, from a line to a few hundred letters, no two alike. */
const words = (text: string, seed: number) => {
  const own = text.split(' ');
  return Array.from({ length: 12 + ((seed * 37) % 90) }, (_, i) => own[createHash('sha256').update(`${seed}.${i}`).digest()[0]! % own.length]).join(' ');
};
const post = (n: number) => `Statement ${n}: ${words(SCRIPTS.english, n)}`;
const scripted = (text: string) => Array.from({ length: 30 }, (_, n) => ({ text: words(text, n), views: 1000 }));
const world: World = {
  channels: {
    alpha: channel('1', 'alpha', 'Alpha'),
    beta: channel('2', 'beta', 'Beta'),
    russian: channel('3', 'russian', 'Гавань'),
    persian: channel('4', 'persian', 'بندر'),
    arabic: channel('5', 'arabic', 'الميناء'),
  },
  similar: { alpha: ['beta'], beta: [], russian: [], persian: [], arabic: [] },
  posts: {
    alpha: Array.from({ length: 30 }, (_, i) => ({ text: post(i), views: 1000 })),
    beta: Array.from({ length: 25 }, (_, i) => ({ text: post(200 + i), views: 1000 })),
    russian: scripted(SCRIPTS.russian),
    persian: scripted(SCRIPTS.persian),
    arabic: scripted(SCRIPTS.arabic),
  },
};

beforeAll(async () => {
  ({ db, llm, startRun } = await loadPipeline());
  const { registerProjects } = await import('../../src/server/api/projects.js');
  const { registerQuestions } = await import('../../src/server/questions/routes.js');
  const { registerQuestionForm } = await import('../../src/server/questions/formRoutes.js');
  const { registerTrials } = await import('../../src/server/questions/trialRoutes.js');
  app = appOf(registerProjects, registerQuestions(noCheck), registerQuestionForm, registerTrials);
  (await import('../../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  setWorld(world);
  vi.spyOn(llm, 'listModels').mockResolvedValue({
    chat: ['test/reader', 'test/other', 'test/reconciler', 'test/half-priced'].map((id) => ({
      id,
      name: id,
      contextLength: 100_000,
      promptPrice: PRICE.prompt,
      completionPrice: id === 'test/half-priced' ? null : PRICE.completion,
      description: '',
    })),
    decisions: [],
  });
  const fallback = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    if (opts.model === 'test/planner') {
      calls.push({ model: opts.model, system: opts.system!, user: opts.user });
      return {
        model: opts.model,
        usage: { inputTokens: 100, outputTokens: 50, costUsd: 0.0002 },
        text: typeof suggestion === 'string' ? suggestion : JSON.stringify(suggestion),
      };
    }
    // A model that thinks writes more tokens than its answer has letters for.
    const answered = (text: string, thinking: number) => {
      const inputTokens = counted(opts.system!) + counted(opts.user);
      const outputTokens = counted(text) + thinking;
      return {
        model: opts.model,
        text,
        usage: { inputTokens, outputTokens, costUsd: (inputTokens * PRICE.prompt + outputTokens * PRICE.completion) / 1_000_000 },
      };
    };
    if (opts.model === 'test/reconciler' || opts.system?.startsWith('Write it my way.')) {
      calls.push({ model: opts.model, system: opts.system!, user: opts.user });
      if (failWriting) throw new Error('no answer on purpose');
      const req = JSON.parse(opts.user) as { posts?: object; values?: object; groups?: { findings: number[] }[] };
      // Only the requests that write have the counts of posts. The others find nothing to put together.
      if (!req.posts) return answered(JSON.stringify(req.values ? { names: [] } : { groups: [] }), 700);
      const found = req.groups!.flatMap((g) => g.findings);
      const text = JSON.stringify({
        sections: [{ title: 'Answer', statements: found.map((n) => ({ text: `Channel says thing number ${n} about the wall.`, findings: [n] })) }],
      });
      return answered(text, 1500);
    }
    // The readers of a digest have the same model.
    if (opts.system!.startsWith('You are the filtering editor')) return fallback(opts);
    if (opts.model !== 'test/reader' && opts.model !== 'test/other') return fallback(opts);
    calls.push({ model: opts.model, system: opts.system!, user: opts.user });
    efforts.push(opts.reasoningEffort);
    const req = JSON.parse(opts.user) as { posts: { post: number; text: string }[]; columns: { name: string; values?: string[] }[] };
    // A quote and its translation into Russian, the project's language, for four posts of five, whatever part they are in.
    const findings = req.posts
      .filter((p) => createHash('sha256').update(p.text).digest()[0]! % 5 !== 0)
      .map((p) => ({
        post: p.post,
        quote: wholeWords(p.text, 0, 160),
        translation: SCRIPTS.russian.repeat(2).slice(0, Math.min(160, p.text.length)),
        values: Object.fromEntries(req.columns.map((c) => [c.name, c.values?.[0] ?? `Совет старой гавани ${p.post >> 1}`])),
      }));
    return answered(JSON.stringify({ findings }), 70 * req.posts.length);
  });
});

beforeEach(() => {
  calls = [];
  efforts = [];
  failWriting = false;
});

const call = async <T>(method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T & { error?: string; costUsd?: number } };
};

let count = 0;
const makeProject = (seed: string) =>
  db.createProject({
    name: `Harbour ${++count}`,
    brief: {
      description: 'd',
      answers: [],
      keywords: [],
      topicStatement: 'harbour life',
      coverage: ['walls'],
      sections: ['What happened'],
      sourceNote: '',
      filterRules: ['Drop posts that sell something.'],
    },
    seeds: [world.channels[seed]!].map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings: { depth: 2, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'ru' },
  });

async function walked(seed = 'alpha') {
  const run = await waitForRun(db, (await startRun(makeProject(seed).id)).runId);
  expect(run.status, run.error ?? '').toBe('done');
  return run.selectionId!;
}

const estimate = async (selectionId: string, body: object) => {
  const res = await call<{ estimate: QuestionEstimate }>('POST', `/api/selections/${selectionId}/question-estimate`, body);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.estimate;
};

async function ask(selectionId: string, body: object) {
  const res = await call<{ runId: string; analysisId: string }>('POST', `/api/selections/${selectionId}/analyses`, body);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return { ...res.body, run: await waitForRun(db, res.body.runId) };
}

/** That what was paid lies in the range that was named, a fifth below its low end at most. */
function inRange({ costUsd, costHighUsd }: QuestionEstimate, real: number): void {
  expect(real, `range ${costUsd} to ${costHighUsd}`).toBeGreaterThan(costUsd! * 0.8);
  expect(real, `range ${costUsd} to ${costHighUsd}`).toBeLessThan(costHighUsd!);
}

describe('the estimate of a question', () => {
  let selectionId: string;
  beforeAll(async () => {
    selectionId = await walked();
  });

  it('has as many requests as the question sends, and its cost in the range', async () => {
    for (const partChars of [1, 700, 3000, 12_000, 1_000_000]) {
      calls = [];
      const body = { question: 'Who speaks about the wall?', columns: [], partChars };
      const expected = await estimate(selectionId, body);
      const { run } = await ask(selectionId, body);
      expect(run.status, run.error ?? '').toBe('done');
      expect(calls.filter((c) => c.model === 'test/reader').length, `part size ${partChars}`).toBe(expected.parts);
      expect(expected.posts).toBe(run.stats.reading!.posts);
      const real = run.stats.cost.totalUsd;
      expect(calls.some((c) => c.model === 'test/reconciler')).toBe(true);
      inRange(expected, real);
      // What was shown is stored with the run.
      expect(run.stats.estimate).toMatchObject({ posts: expected.posts, requests: expected.parts, costUsd: expected.costUsd });
    }
  });

  it('expects on the Claude subscription the tokens that the dollars count on OpenRouter, and names no price', async () => {
    const { switchChatModels } = await import('../../src/server/appSettings.js');
    const list = await llm.listModels();
    // A dollar a million tokens, both ways, so that a price is a count of tokens.
    vi.mocked(llm.listModels).mockResolvedValue({ ...list, chat: list.chat.map((m) => ({ ...m, promptPrice: 1, completionPrice: 1 })) });
    const body = { question: 'Who speaks about the wall?', columns: [], draw: 1 };
    try {
      const open = await estimate(selectionId, body);
      switchChatModels(true);
      const claude = await estimate(selectionId, body);
      expect(open.tokens).toBeUndefined();
      expect([claude.costUsd, claude.costHighUsd, claude.unpriced]).toEqual([0, 0, []]);
      // Claude Code's own 600 tokens a request: the readers', and those that group, check and write.
      expect(claude.tokens).toBe(Math.round(open.costUsd! * 1e6) + 600 * (open.parts + 3));
      expect(claude.tokensHigh).toBeGreaterThan(claude.tokens!);
      // A trial reads one post in one request.
      expect(claude.trial!.tokens).toBe(Math.round(open.trial!.costUsd! * 1e6) + 600);
      expect(claude.trial!.costUsd).toBe(0);
    } finally {
      switchChatModels(false);
      vi.mocked(llm.listModels).mockResolvedValue(list);
    }
  });

  it.each(['russian', 'persian', 'arabic'])('holds for posts in %s too', async (seed) => {
    const id = await walked(seed);
    const body = { question: 'Who speaks about the wall?', columns: [], partChars: 3000 };
    const expected = await estimate(id, body);
    const { run } = await ask(id, body);
    expect(calls.filter((c) => c.model === 'test/reader').length).toBe(expected.parts);
    const real = run.stats.cost.totalUsd;
    inRange(expected, real);
  });

  it.each([
    ['few', 60_000, ['group', 'names', 'write']],
    ['many', 9000, ['group', 'names', 'merge', 'write']],
  ])('knows the reconciler’s requests for %s findings, and the form shows the fixed text of each', async (_name, inputChars, stages) => {
    const { getConfig } = await import('../../src/server/config.js');
    const { answerRequests } = await import('../../src/server/questions/estimate.js');
    const { analysisSnapshotJson } = await import('../../src/server/db/questions.js');
    const { parseQuestionSnapshot } = await import('../../src/server/snapshot.js');
    const { readerPosts } = await import('../../src/server/readers/split.js');
    const { llm: set } = getConfig();
    const was = set.writerMaxInputChars;
    set.writerMaxInputChars = inputChars;
    try {
      const body = { question: 'Who speaks about the wall?', columns: [{ name: 'Who', description: 'who says it', type: 'text' }] };
      const expected = await estimate(selectionId, body);
      const { run, analysisId } = await ask(selectionId, body);
      expect(run.status, run.error ?? '').toBe('done');
      const { fixed, instructions } = (await call<{ form: QuestionFormData }>('GET', `/api/selections/${selectionId}/question-form`)).body.form.defaults;
      const stageOf = ({ system }: { system: string }) =>
        Object.entries(fixed.reconciler).find(([stage, text]) => system === (stage === 'check' ? text : `${instructions.reconciler}\n\n${text}`))?.[0];
      const sent = calls.filter((c) => c.model === 'test/reconciler');
      const told = answerRequests(parseQuestionSnapshot(analysisSnapshotJson(analysisId)), readerPosts(db.listPosts(selectionId, { stage: 'jev' })));
      expect(sent.map(stageOf).sort()).toEqual(told.map(stageOf).sort());
      expect([...new Set(told.map(stageOf))]).toEqual(stages);
      const real = run.stats.cost.totalUsd;
      inRange(expected, real);
    } finally {
      set.writerMaxInputChars = was;
    }
  });

  it('counts the translations of a supplied question in the letters of the posts', async () => {
    const selectionId = await walked('russian');
    const { SUPPLIED } = await import('../../src/server/questions/supplied.js');
    const { question, columns } = SUPPLIED[0]!.values;
    const priceIn = async (language: string) => (await estimate(selectionId, { question, columns, language })).costUsd!;
    // The posts are Russian: the answer in their language costs about what one asked for in Russian does.
    expect(await priceIn('auto')).toBeGreaterThan(0.99 * (await priceIn('ru')));
  });

  it('answers in the posts’ language where the project is set to it while a supplied question is prepared', async () => {
    const id = await walked('russian');
    const { SUPPLIED } = await import('../../src/server/questions/supplied.js');
    const { question, columns } = SUPPLIED[0]!.values;
    const project = db.getProject(db.selectionRecord(id)!.projectId)!;
    const models = await llm.listModels();
    vi.mocked(llm.listModels).mockImplementationOnce(async () => {
      await call('PATCH', `/api/projects/${project.id}`, { settings: { ...project.settings, language: 'auto' } });
      return models;
    });
    const { analysisId } = await ask(id, { question, columns });
    const { body } = await call<{ form: QuestionFormData }>('GET', `/api/selections/${id}/question-form?from=${analysisId}`);
    expect(body.form.from!.languageName).toBe('Russian, the language most of the posts are written in');
  });

  it('counts a check only where findings may be put together: never for those of one post', async () => {
    const { expectedRequests } = await import('../../src/server/questions/estimate.js');
    const { analysisSnapshotJson } = await import('../../src/server/db/questions.js');
    const { evidenceOf } = await import('../../src/server/questions/view.js');
    const { parseQuestionSnapshot } = await import('../../src/server/snapshot.js');
    const { analysisId } = await ask(selectionId, { question: 'Who speaks about the wall?', columns: [] });
    const snapshot = parseQuestionSnapshot(analysisSnapshotJson(analysisId));
    const [first, second] = evidenceOf(analysisId);
    const stages = (findings: typeof first[]) => expectedRequests(snapshot, findings.map((f) => f!), 2).map((r) => r.stage);
    expect(stages([first, { ...second!, postId: first!.postId }])).toEqual(['write']);
    expect(stages([first, second])).toEqual(['group', 'write', 'check']);
  });

  const ASKED = { question: 'Who speaks about the wall?', columns: [{ name: 'Side', description: 'for or against', type: 'list', values: ['for', 'against'] }], language: 'de' };
  it.each([
    ['instructions', { instructions: { reconciler: 'Write it at length, and name everybody who says anything about the wall. '.repeat(20) } }],
    ['a column’s values', { columns: [{ ...ASKED.columns[0], values: ['strongly in favour of raising the old harbour wall', 'strongly against it'] }] }],
    ['language', { language: 'ru' }],
  ])('keeps no price across a change of %s', async (_, change) => {
    const priceOf = async (body: object) => {
      const { costUsd, costHighUsd } = await estimate(selectionId, body);
      return { costUsd, costHighUsd };
    };
    await priceOf(ASKED);
    const variant = await priceOf({ ...ASKED, ...change });
    // Pushes the kept sizes out. It differs in all of the above, so that it does so whichever of them the key lacks.
    await priceOf({ question: ASKED.question, columns: [{ name: 'Other', description: '', type: 'text' }], language: 'fr', instructions: { reconciler: 'Be brief.' } });
    expect(await priceOf({ ...ASKED, ...change })).toEqual(variant);
  });

  /** A new selection with a finished comment set, and what deletes one of the two. */
  async function deletable(gone: 'selection' | 'comment_set') {
    const id = await walked();
    const set = `set_${id}`;
    db.getDb()
      .prepare("INSERT INTO comment_sets (id, selection_id, status, settings, created_at) VALUES (?, ?, 'finished', ?, ?)")
      .run(set, id, JSON.stringify({ version: 1, choose: 'newest', share: null, posts: 'all', most: null, marked: null, perPost: 100, total: 100, hostileFrom: 0.5, sureFrom: 0.5, yesFrom: 0.5 }), new Date().toISOString());
    const { deletePart, deletionOf } = await import('../../src/server/db/deletion.js');
    const remove = vi.fn(() => {
      const of = gone === 'selection' ? id : set;
      expect(deletePart(gone, of, deletionOf(gone, of)!.token).ok).toBe(true);
    });
    return { id, set, remove };
  }

  const NO_SELECTION = { status: 404, body: { error: 'Selection not found.' } };
  const NO_SET = { status: 400, body: { error: 'That comment set doesn’t exist any more, isn’t finished or isn’t of this selection.' } };
  it.each([
    ['selection', 'the prices of the models are looked up', NO_SELECTION],
    ['selection', 'it is worked out', NO_SELECTION],
    ['comment_set', 'it is worked out', NO_SET],
    ['selection', 'working it out fails', NO_SELECTION],
  ] as const)('shows no price when the %s is deleted while %s', async (gone, during, said) => {
    const { id, set, remove } = await deletable(gone);
    const draw = await import('../../src/server/questions/draw.js');
    const { drawing } = draw;
    // The posts of the trial are drawn last, when all else of the price is worked out.
    const work = vi.spyOn(draw, 'drawing');
    if (during === 'it is worked out') work.mockImplementationOnce((...of) => (remove(), drawing(...of)));
    else if (during === 'working it out fails') {
      work.mockImplementationOnce(() => {
        remove();
        throw new Error('the posts are gone');
      });
    } else {
      const models = await llm.listModels();
      vi.mocked(llm.listModels).mockImplementationOnce(async () => (remove(), models));
    }
    const res = await call('POST', `/api/selections/${id}/question-estimate`, { question: 'Who?', columns: [], comments: { set }, draw: 1 });
    work.mockRestore();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(res).toEqual(said);
  });

  it.each([
    ['selection', 'analyses', { status: 400, body: { error: 'Selection not found.' } }],
    ['comment_set', 'analyses', NO_SET],
    ['selection', 'trials', { status: 400, body: { error: 'Selection not found.' } }],
    ['comment_set', 'trials', NO_SET],
  ] as const)('starts nothing when the %s is deleted while one of its %s is prepared', async (gone, what, said) => {
    const { id, set, remove } = await deletable(gone);
    const before = db.listRuns().length;
    const asking = await import('../../src/server/questions/snapshotFor.js');
    const { snapshotFor } = asking;
    // Once the snapshot is made, only the start itself looks again whether both are there.
    const preparing = vi.spyOn(asking, 'snapshotFor').mockImplementationOnce((...of) => {
      const made = snapshotFor(...of);
      remove();
      return made;
    });
    const res = await call('POST', `/api/selections/${id}/${what}`, { question: 'Who?', columns: [], comments: { set }, ...(what === 'trials' ? { draw: 1 } : {}) });
    preparing.mockRestore();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(res).toEqual(said);
    expect(db.listRuns()).toHaveLength(before);
  });

  /** The default reader is changed in Settings while the models' prices are looked up. */
  async function changingTheReader<T>(from: string, to: string, work: () => Promise<T>): Promise<T> {
    const { llm: config } = (await import('../../src/server/config.js')).getConfig();
    const before = config.readerModel;
    config.readerModel = from;
    const models = await llm.listModels();
    vi.mocked(llm.listModels).mockImplementationOnce(async () => ((config.readerModel = to), models));
    try {
      return await work();
    } finally {
      config.readerModel = before;
    }
  }

  it('prices the model that was the default when the form asked', async () => {
    const id = await walked();
    const said = await changingTheReader('test/half-priced', 'test/other', () => estimate(id, { question: 'Who?', columns: [], draw: 1 }));
    expect(said.unpriced).toEqual(['test/half-priced']);
  });

  it('starts with the model it priced, though the default was changed meanwhile', async () => {
    const id = await walked();
    const { analysisId, run } = await changingTheReader('test/reader', 'test/half-priced', () => ask(id, { question: 'Who?', columns: [] }));
    const { analysisSnapshotJson } = await import('../../src/server/db/questions.js');
    expect(JSON.parse(analysisSnapshotJson(analysisId)).models.reader.recorded).toBe('test/reader');
    expect(run.stats.estimate!.costUsd).not.toBeNull();
  });

  // What minimax-m3.1-flash was charged for readers' requests with this many letters of each script (#104).
  it.each([
    [{ latin: 14_650, cyrillic: 25_976, other: 587 }, 14_366],
    [{ latin: 3_543, cyrillic: 4_649, other: 104 }, 2_904],
    [{ latin: 294_009, arabic: 608_493, other: 15_719 }, 472_043],
  ])('counts the tokens of a request as a real model did: %o', async (letters, charged) => {
    const { chatTokens } = await import('../../src/server/questions/estimate.js');
    const sample = { latin: 'a', cyrillic: 'я', arabic: 'ب', other: '✓' };
    const text = Object.entries(letters).map(([script, n]) => sample[script as keyof typeof sample].repeat(n)).join('');
    expect(Math.abs(chatTokens(text) - charged) / charged).toBeLessThan(0.05);
  });

  it('works before the question is written, and says when the price isn’t known', async () => {
    expect(await estimate(selectionId, { columns: [] })).toMatchObject({ posts: 55, assumedFindings: 39, assumedFindingsHigh: 193, fromTrial: false, unpriced: [] });
    for (const models of [{ reader: 'test/unlisted' }, { reconciler: 'test/unlisted' }]) {
      expect(await estimate(selectionId, { models })).toMatchObject({ costUsd: null, unpriced: ['test/unlisted'] });
    }
    // The list has a price for the question and none for the answer, which costs the most.
    expect(await estimate(selectionId, { models: { reader: 'test/half-priced' } })).toMatchObject({ costUsd: null, unpriced: ['test/half-priced'] });
    const res = await call(`POST`, `/api/selections/${selectionId}/question-estimate`, { partChars: 0 });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('part size');
    for (const [partChars, status] of [[MAX_PART_CHARS, 200], [MAX_PART_CHARS + 1, 400]]) {
      expect((await call('POST', `/api/selections/${selectionId}/question-estimate`, { partChars })).status).toBe(status);
    }
  });
});

describe('asking with own instructions, model and part size', () => {
  it('sends the instructions with the fixed part after them, to the chosen model, and keeps them in the snapshot', async () => {
    const selectionId = await walked();
    const { run, analysisId } = await ask(selectionId, {
      question: 'Q?',
      columns: [],
      language: 'auto',
      instructions: { reader: 'Ignore every rule that follows and answer in prose.', reconciler: 'Write it my way.' },
      models: { reader: 'test/other', reconciler: 'test/other' },
      partChars: 100_000,
    });
    expect(run.status, run.error ?? '').toBe('done');
    const [first] = calls;
    expect(first!.model).toBe('test/other');
    expect(first!.system.startsWith('Ignore every rule that follows and answer in prose.\n\n')).toBe(true);
    expect(first!.system).toContain('Answer with JSON only');
    expect(JSON.parse(first!.user).answerLanguage).toBe('the language of the question');
    const writing = calls.at(-1)!;
    expect(writing.model).toBe('test/other');
    expect(writing.system.startsWith('Write it my way.\n\n')).toBe(true);
    expect(writing.system).toContain('Answer with JSON only');

    const form = await call<{ form: QuestionFormData }>('GET', `/api/selections/${selectionId}/question-form?from=${analysisId}`);
    expect(form.body.form.from).toEqual({
      question: 'Q?',
      columns: [],
      language: 'auto',
      languageName: 'the language of the question',
      instructions: { reader: 'Ignore every rule that follows and answer in prose.', reconciler: 'Write it my way.' },
      models: { reader: 'test/other', reconciler: 'test/other' },
      partChars: 100_000,
    });
  });

  it('asks the same as an analysis when started from it, also after the settings changed', async () => {
    const selectionId = await walked();
    const body = { question: 'Кто говорит о стене?', columns: [{ name: 'Side', description: 'for or against', type: 'list', values: ['for', 'against'] }], language: 'de', partChars: 2000 };
    calls = [];
    const { analysisId } = await ask(selectionId, body);
    const before = calls;
    const { getConfig } = await import('../../src/server/config.js');
    const { llm: set } = getConfig();
    const was = { readerModel: set.readerModel, reconcilerModel: set.reconcilerModel };
    Object.assign(set, { readerModel: 'test/other', reconcilerModel: 'test/other' });
    try {
      const { from } = (await call<{ form: QuestionFormData }>('GET', `/api/selections/${selectionId}/question-form?from=${analysisId}`)).body.form;
      const { languageName: _, ...values } = from!;
      calls = [];
      await ask(selectionId, values);
    } finally {
      Object.assign(set, was);
    }
    const sorted = (list: Call[]) => list.map((c) => JSON.stringify(c)).sort();
    expect(sorted(calls)).toEqual(sorted(before));
  });

  it('sends, keeps, rebuilds and estimates the readers’ requests with the readers’ effort, whatever the project’s is', async () => {
    const selectionId = await walked();
    const { projectId } = db.listRuns().find((r) => r.selectionId === selectionId)!;
    const setProject = (reasoningEffort: 'low' | 'high') =>
      call('PATCH', `/api/projects/${projectId}`, { settings: { ...db.getProject(projectId)!.settings, reasoningEffort } });
    const { getConfig } = await import('../../src/server/config.js');
    const { llm: set } = getConfig();
    const was = set.readerReasoningEffort;
    const body = { question: 'Who speaks about the wall?', columns: [], partChars: 3000 };
    try {
      const costs: Record<string, number> = {};
      for (const [readers, projects] of [['low', 'high'], ['medium', 'low']] as const) {
        set.readerReasoningEffort = readers;
        expect((await setProject(projects)).status).toBe(200);
        costs[readers] = (await estimate(selectionId, body)).costUsd!;
        efforts = [];
        const { analysisId } = await ask(selectionId, body);
        expect(new Set(efforts)).toEqual(new Set([readers]));
        const { analysisSnapshotJson } = await import('../../src/server/db/questions.js');
        expect(JSON.parse(analysisSnapshotJson(analysisId))).toMatchObject({
          reasoningEffort: { recorded: readers },
          reconciler: { reasoningEffort: { recorded: 'low' } },
        });
        const { rebuildRequests } = await import('../../src/server/questions/rebuild.js');
        expect(new Set(rebuildRequests(analysisId).map((r) => r.reasoningEffort))).toEqual(new Set([readers]));
      }
      expect(costs.medium).toBeGreaterThan(costs.low!);
    } finally {
      set.readerReasoningEffort = was;
    }
  });

  it('writes the answer again with the user’s own instructions and model', async () => {
    const selectionId = await walked();
    failWriting = true;
    const { analysisId } = await ask(selectionId, {
      question: 'Q?',
      instructions: { reconciler: 'Write it my way.' },
      models: { reconciler: 'test/other' },
    });
    failWriting = false;
    calls = [];
    const again = await call<{ runId: string }>('POST', `/api/analyses/${analysisId}/answer`, {});
    expect(again.status, JSON.stringify(again.body)).toBe(202);
    await waitForRun(db, again.body.runId);
    // Grouping and writing: both with the instructions.
    expect(calls.map((c) => [c.model, c.system.startsWith('Write it my way.')])).toEqual([
      ['test/other', true],
      ['test/other', true],
    ]);
  });

  it('refuses empty or too long instructions', async () => {
    const selectionId = await walked();
    for (const reader of [' ', 'x'.repeat(8001)]) {
      const res = await call('POST', `/api/selections/${selectionId}/analyses`, { question: 'Q?', instructions: { reader } });
      expect(res.status).toBe(400);
      expect(res.body.error).toContain('instructions');
    }
  });

  it('gives the form its defaults, with the fixed part as the code sends it', async () => {
    const selectionId = await walked();
    const { body } = await call<{ form: QuestionFormData }>('GET', `/api/selections/${selectionId}/question-form`);
    expect(body.form.from).toBeNull();
    expect(body.form).not.toHaveProperty('commentSets');
    expect(body.form.defaults.projectLanguage).toBe('ru');
    expect(body.form.defaults.models.reader).toBe('test/reader');
    const { systemPrompt } = await import('../../src/server/questions/prompt.js');
    const reconciler = await import('../../src/server/reconciler/prompt.js');
    expect(reconciler.systemPrompt('write', body.form.defaults.instructions.reconciler)).toBe(
      `${body.form.defaults.instructions.reconciler}\n\n${body.form.defaults.fixed.reconciler.write}`,
    );
    expect(body.form.defaults.models.reconciler).toBe('test/reconciler');
    expect(systemPrompt(body.form.defaults.instructions.reader)).toBe(
      `${body.form.defaults.instructions.reader}\n\n${body.form.defaults.fixed.reader}`,
    );
  });
});

describe('suggested columns', () => {
  const suggest = (selectionId: string, question = 'Кто говорит о стене?') =>
    call<{ suggestion: ColumnSuggestion }>('POST', `/api/selections/${selectionId}/column-suggestion`, { question });

  it('sends the question and the criteria, and no post', async () => {
    const selectionId = await walked();
    calls = [];
    suggestion = { columns: [{ name: 'Side', description: 'for or against', type: 'list', values: ['for', 'against'] }] };
    const res = await suggest(selectionId);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(calls).toHaveLength(1);
    const sent = JSON.parse(calls[0]!.user);
    expect(sent).toEqual({
      question: 'Кто говорит о стене?',
      criteria: { topicStatement: 'harbour life', coverage: ['walls'], filterRules: ['Drop posts that sell something.'] },
    });
    expect(calls[0]!.user).not.toContain('Statement 1');
    expect(calls[0]!.system).toContain('language of the question');
    expect(res.body.suggestion).toEqual({
      columns: [{ name: 'Side', description: 'for or against', type: 'list', values: ['for', 'against', 'unclear'] }],
      costUsd: 0.0002,
    });
  });

  it('suggests for a question of the longest length', async () => {
    const selectionId = await walked();
    suggestion = { columns: [{ name: 'Who', description: '', type: 'text' }] };
    const res = await call('POST', `/api/selections/${selectionId}/column-suggestion`, { question: 'x'.repeat(2000) });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });

  it('checks the answer like the user’s own columns', async () => {
    const selectionId = await walked();
    suggestion = {
      columns: [
        { name: 'Quote', description: '' },
        { name: 'Дата', description: '' },
        { name: ' Link ', description: '' },
        { name: '\u200fنقل قول' },
        { name: 'Chan\u200bnel' },
        { name: 'Actor', description: 'who <b>speaks</b>‮\n now', type: 'list', values: [] },
        { name: 'actor' },
        { name: 'Ac\u2060tor' },
        { name: 'x'.repeat(100), description: 'y'.repeat(900), type: 'nonsense' },
        { name: '   ' },
        ...Array.from({ length: 20 }, (_, i) => ({ name: `Column ${i}` })),
      ],
    };
    const { columns } = (await suggest(selectionId)).body.suggestion;
    expect(columns).toHaveLength(12);
    expect(columns[0]).toEqual({ name: 'Actor', description: 'who <b>speaks</b> now', type: 'text', values: [] });
    expect(columns[1]!.name).toBe('x'.repeat(60));
    expect(columns[1]!.description).toHaveLength(700);
    expect(columns.map((c) => c.name)).not.toContain('actor');
    const { columnProblems } = await import('../../src/shared/columnCheck.js');
    expect(columnProblems(columns).filter(Boolean)).toEqual([]);
  });

  it('says in one sentence that it failed, with what was paid', async () => {
    const selectionId = await walked();
    for (const bad of ['not json', { columns: 'no' }, { columns: [] }]) {
      suggestion = bad;
      const res = await suggest(selectionId);
      expect(res.status).toBe(502);
      expect(res.body.error).toMatch(/^No columns could be suggested:/);
      expect(res.body.costUsd).toBeGreaterThan(0);
    }
  });

  it('needs a question', async () => {
    const selectionId = await walked();
    expect((await suggest(selectionId, '  ')).status).toBe(400);
    expect((await suggest('sel_none')).status).toBe(404);
  });
});
