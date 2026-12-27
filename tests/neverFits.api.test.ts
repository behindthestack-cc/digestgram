import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from './fixtures/bubble.js';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import type { AnalysisView } from '../src/shared/questions.js';
import { wholeWords } from './helpers/wholeWords.js';
import { appOf, noCheck } from './helpers/appOf.js';

/**
 * A reader whose every answer is cut off (#130): a question, a trial and a digest stop asking after a
 * few parts, and say why. The fake answers as a model does that thinks until the room is used up.
 */

fs.writeFileSync(
  process.env.CONFIG_PATH!,
  patchedConfig([
    ["readerModel: ''", 'readerModel: test/reader'],
    ['partChars: 12000', 'partChars: 300'],
    ["reconcilerModel: ''", 'reconcilerModel: test/reconciler'],
  ]),
);

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let app: FastifyInstance;
let cfg: { llm: { writerMaxInputChars: number } };

/** Which readers are cut off. */
let thinks = { question: true, digest: false };
let reads = 0;

const words = (seed: number) => Array.from({ length: 30 }, (_, i) => createHash('sha256').update(`${seed}.${i}`).digest('hex').slice(0, 6)).join(' ');
const posts = (from: number) => Array.from({ length: 30 }, (_, i) => ({ text: `Statement ${from + i}: ${words(from + i)}`, views: 1000 }));
const world: World = {
  channels: { alpha: channel('1', 'alpha', 'Alpha'), beta: channel('2', 'beta', 'Beta') },
  similar: { alpha: ['beta'], beta: [] },
  posts: { alpha: posts(0), beta: posts(100) },
};
/** Three parts have ended when the reading stops, and at most eight were on their way beside two of them. */
const MOST_PARTS = 10;

beforeAll(async () => {
  let llm: Pipeline['llm'];
  ({ db, llm, startRun } = await loadPipeline());
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerMissingParts } = await import('../src/server/questions/missingRoutes.js');
  const { registerTrials } = await import('../src/server/questions/trialRoutes.js');
  app = appOf(registerQuestions(noCheck), registerMissingParts, registerTrials);
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  cfg = (await import('../src/server/config.js')).getConfig();
  setWorld(world);
  vi.spyOn(llm, 'listModels').mockResolvedValue({
    chat: ['test/reader', 'test/reconciler'].map((id) => ({ id, name: id, contextLength: 100_000, promptPrice: 0.1, completionPrice: 0.4, description: '' })),
    decisions: [],
  });
  const chat = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    if (opts.model !== 'test/reader' && opts.model !== 'test/reconciler') return chat(opts);
    const usage = { inputTokens: 1000, outputTokens: 16_000, costUsd: 0.01 };
    if (opts.model === 'test/reconciler') return { model: opts.model, usage, text: JSON.stringify({ sections: [], groups: [], names: [] }) };
    const digest = opts.system!.startsWith('You are the filtering editor');
    if (!digest) reads++;
    if (digest ? thinks.digest : thinks.question) {
      if (digest) reads++;
      await new Promise((r) => setTimeout(r, 5));
      return { model: opts.model!, usage, text: '{"findings":[{"po', cutOff: { maxTokens: opts.maxTokens! } };
    }
    if (digest) return chat(opts);
    const { posts: given } = JSON.parse(opts.user) as { posts: { post: number; text: string }[] };
    return { model: opts.model!, usage, text: JSON.stringify({ findings: given.map((p) => ({ post: p.post, quote: wholeWords(p.text, 0, 20), translation: 't', values: {} })) }) };
  });
});

beforeEach(() => {
  thinks = { question: true, digest: false };
  reads = 0;
});

const call = async <T>(method: 'GET' | 'POST', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T & { error?: string } };
};

let count = 0;
async function walk() {
  const project = db.createProject({
    name: `Cut ${++count}`,
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'harbour life', coverage: ['walls'], sections: ['What happened'], sourceNote: '', filterRules: [] },
    seeds: [world.channels.alpha!].map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings: { depth: 2, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
  });
  return waitForRun(db, (await startRun(project.id)).runId);
}

const analysisOf = async (id: string) => (await call<{ analysis: AnalysisView }>('GET', `/api/analyses/${id}`)).body.analysis;
const SAID = /every answer of test\/reader was cut off, empty or unreadable.*another reader model.*lower effort/s;

describe('a reader whose every answer is cut off', () => {
  it('stops a question after a few parts, says why, and leaves the parts to be read', async () => {
    const run = await walk();
    const res = await call<{ runId: string; analysisId: string }>('POST', `/api/selections/${run.selectionId}/analyses`, {
      question: 'Who speaks about the wall?',
      columns: [],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    const asked = await waitForRun(db, res.body.runId);
    expect(asked.status).toBe('failed');
    expect(asked.error).toMatch(/^No part could be read, so there are no findings\. No more was asked/);
    expect(asked.error).toMatch(SAID);
    // Each part is one post: once with the usual room and once with double.
    expect(reads).toBeLessThanOrEqual(2 * MOST_PARTS);
    const view = await analysisOf(res.body.analysisId);
    expect(view.parts.length).toBeGreaterThan(30);
    // Every part failed, and those that weren't asked say why.
    expect(view.parts.every((p) => p.state === 'failed')).toBe(true);
    const left = view.parts.filter((p) => SAID.test(p.error!));
    expect(left.length).toBeGreaterThanOrEqual(view.parts.length - MOST_PARTS);

    thinks.question = false;
    const more = await call<{ runId: string }>('POST', `/api/analyses/${res.body.analysisId}/missing-parts`);
    expect(more.status, JSON.stringify(more.body)).toBe(202);
    await waitForRun(db, more.body.runId);
    expect((await analysisOf(res.body.analysisId)).postsRead).toBe(view.posts);
  });

  it('stops a trial alike', async () => {
    const run = await walk();
    const res = await call<{ runId: string; trialId: string }>('POST', `/api/selections/${run.selectionId}/trials`, {
      question: 'Who speaks about the wall?',
      columns: [],
      draw: 1,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    const tried = await waitForRun(db, res.body.runId);
    expect(tried.status).toBe('failed');
    expect(tried.error).toMatch(SAID);
    expect(reads).toBeLessThanOrEqual(2 * MOST_PARTS);
  });

  it('stops a digest’s readers, and the digest is written from the posts’ first words', async () => {
    thinks = { question: false, digest: true };
    const run = await walk();
    expect(run.status, run.error ?? '').toBe('done');
    expect(reads).toBeLessThanOrEqual(2 * MOST_PARTS);
    expect(run.stats.reading!.note).toMatch(/\d+ posts were not read by a reader: /);
    expect(run.stats.reading!.note).toMatch(SAID);
  });

  it('fails a digest that the writer couldn’t get in full, and says why', async () => {
    thinks = { question: false, digest: true };
    const room = cfg.llm.writerMaxInputChars;
    cfg.llm.writerMaxInputChars = 1500;
    try {
      const run = await walk();
      expect(run.status).toBe('failed');
      expect(run.error).toMatch(/^No post was read by a reader: /);
      expect(run.error).toMatch(SAID);
    } finally {
      cfg.llm.writerMaxInputChars = room;
    }
  });
});
