import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from './fixtures/bubble.js';
import type { ColumnSuggestion, QuestionEstimate, QuestionFormData } from '../src/shared/questionForm.js';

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

/** The fake counts tokens in its own way: four characters each, whatever the script. */
const counted = (s: string) => Math.ceil(s.length / 4);

interface Call {
  model: string;
  system: string;
  user: string;
}
let calls: Call[] = [];
let suggestion: unknown = { columns: [] };
let failWriting = false;

const words = (seed: number, count: number) =>
  Array.from({ length: count }, (_, i) => createHash('sha256').update(`${seed}.${i}`).digest('hex').slice(0, 6)).join(' ');
/** Posts from a short line to a few hundred words. */
const post = (n: number) => `Statement ${n}: ${words(n, 10 + ((n * 37) % 90))}`;
const world: World = {
  channels: { alpha: channel('1', 'alpha', 'Alpha'), beta: channel('2', 'beta', 'Beta') },
  similar: { alpha: ['beta'], beta: [] },
  posts: {
    alpha: Array.from({ length: 30 }, (_, i) => ({ text: post(i), views: 1000 })),
    beta: Array.from({ length: 25 }, (_, i) => ({ text: post(200 + i), views: 1000 })),
  },
};

beforeAll(async () => {
  ({ db, llm, startRun } = await loadPipeline());
  app = (await import('../src/server/api.js')).buildApp();
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  setWorld(world);
  vi.spyOn(llm, 'listModels').mockResolvedValue({
    chat: ['test/reader', 'test/other', 'test/reconciler'].map((id) => ({
      id,
      name: id,
      contextLength: 100_000,
      promptPrice: PRICE.prompt,
      completionPrice: PRICE.completion,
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
      const found = (JSON.parse(opts.user) as { findings: { finding: number }[] }).findings.map((f) => f.finding);
      const text = JSON.stringify({
        sections: [{ title: 'Answer', statements: found.map((n) => ({ text: `Channel says thing number ${n} about the wall.`, findings: [n] })) }],
      });
      return answered(text, 3000);
    }
    if (opts.model !== 'test/reader' && opts.model !== 'test/other') return fallback(opts);
    calls.push({ model: opts.model, system: opts.system!, user: opts.user });
    const req = JSON.parse(opts.user) as { posts: { post: number; text: string }[] };
    // A quote and its translation for every second post.
    const findings = req.posts
      .filter((p) => p.post % 2 === 1)
      .map((p) => ({ post: p.post, quote: p.text.slice(0, 200), translation: `(in other words) ${p.text.slice(0, 200)}`, values: {} }));
    return answered(JSON.stringify({ findings }), 60 * req.posts.length);
  });
});

beforeEach(() => {
  calls = [];
  failWriting = false;
});

const call = async <T>(method: 'GET' | 'POST', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T & { error?: string; costUsd?: number } };
};

let count = 0;
const makeProject = () =>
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
    seeds: [world.channels.alpha!].map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings: { depth: 2, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'ru' },
  });

async function walked() {
  const run = await waitForRun(db, (await startRun(makeProject().id)).runId);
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

describe('the estimate of a question', () => {
  let selectionId: string;
  beforeAll(async () => {
    selectionId = await walked();
  });

  it('has as many requests as the question sends, and its cost within 20%', async () => {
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
      expect(Math.abs(expected.costUsd! - real) / real, `estimate ${expected.costUsd}, real ${real}`).toBeLessThan(0.2);
      // What was shown is stored with the run.
      expect(run.stats.estimate).toMatchObject({ posts: expected.posts, requests: expected.parts, costUsd: expected.costUsd });
    }
  });

  it('works before the question is written, and says when the price isn’t known', async () => {
    expect(await estimate(selectionId, { columns: [] })).toMatchObject({ posts: 55, assumedFindings: 28, unpriced: [] });
    for (const models of [{ reader: 'test/unlisted' }, { reconciler: 'test/unlisted' }]) {
      expect(await estimate(selectionId, { models })).toMatchObject({ costUsd: null, unpriced: ['test/unlisted'] });
    }
    const res = await call(`POST`, `/api/selections/${selectionId}/question-estimate`, { partChars: 0 });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('part size');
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
    expect(calls.map((c) => [c.model, c.system.startsWith('Write it my way.')])).toEqual([['test/other', true]]);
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
    expect(body.form.defaults.projectLanguage).toBe('ru');
    expect(body.form.defaults.models.reader).toBe('test/reader');
    const { systemPrompt } = await import('../src/server/questions/prompt.js');
    const reconciler = await import('../src/server/reconciler/prompt.js');
    expect(reconciler.systemPrompt('answer', body.form.defaults.instructions.reconciler)).toBe(
      `${body.form.defaults.instructions.reconciler}\n\n${body.form.defaults.fixed.reconciler}`,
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

  it('checks the answer like the user’s own columns', async () => {
    const selectionId = await walked();
    suggestion = {
      columns: [
        { name: 'Quote', description: '' },
        { name: 'Дата', description: '' },
        { name: ' Link ', description: '' },
        { name: 'Actor', description: 'who <b>speaks</b>‮\n now', type: 'list', values: [] },
        { name: 'actor' },
        { name: 'x'.repeat(100), description: 'y'.repeat(600), type: 'nonsense' },
        { name: '   ' },
        ...Array.from({ length: 20 }, (_, i) => ({ name: `Column ${i}` })),
      ],
    };
    const { columns } = (await suggest(selectionId)).body.suggestion;
    expect(columns).toHaveLength(12);
    expect(columns[0]).toEqual({ name: 'Actor', description: 'who <b>speaks</b> now', type: 'text', values: [] });
    expect(columns[1]!.name).toBe('x'.repeat(60));
    expect(columns[1]!.description).toHaveLength(500);
    expect(columns.map((c) => c.name)).not.toContain('actor');
    const { columnProblems } = await import('../src/shared/columnCheck.js');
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
