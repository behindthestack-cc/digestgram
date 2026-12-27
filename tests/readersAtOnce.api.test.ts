import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from './fixtures/bubble.js';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { wholeWords } from './helpers/wholeWords.js';
import { appOf, noCheck } from './helpers/appOf.js';

/** How many requests are on their way at once, counted at the fake model gateway. */

fs.writeFileSync(
  process.env.CONFIG_PATH!,
  patchedConfig([
    ["readerModel: ''", 'readerModel: test/reader'],
    ['partChars: 12000', 'partChars: 700'],
    ["reconcilerModel: ''", 'reconcilerModel: test/reconciler'],
    ['maxPostsPerRequest: 30', 'maxPostsPerRequest: 2'],
  ]),
);

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let app: FastifyInstance;
let cfg: { llm: { maxConcurrency: number; writerMaxInputChars: number } };

type Kind = 'jev' | 'digestReader' | 'questionReader' | 'reconciler';
const now: Record<Kind, number> = { jev: 0, digestReader: 0, questionReader: 0, reconciler: 0 };
const most: Record<Kind, number> = { ...now };
/** Holds a request long enough for every other one that may go along with it to have started. */
async function counted<T>(kind: Kind, answer: () => Promise<T>): Promise<T> {
  most[kind] = Math.max(most[kind], ++now[kind]);
  try {
    await new Promise((r) => setTimeout(r, 40));
    return await answer();
  } finally {
    now[kind]--;
  }
}

// Words of their own for every post, so that the prefilter takes none for a repost.
const words = (seed: number, count: number) =>
  Array.from({ length: count }, (_, i) => createHash('sha256').update(`${seed}.${i}`).digest('hex').slice(0, 6)).join(' ');
const posts = (from: number) => Array.from({ length: 30 }, (_, i) => ({ text: `Statement ${from + i}: ${words(from + i, 60)}`, views: 1000 }));
const world: World = {
  channels: { alpha: channel('1', 'alpha', 'Alpha'), beta: channel('2', 'beta', 'Beta') },
  similar: { alpha: ['beta'], beta: [] },
  posts: { alpha: posts(0), beta: posts(100) },
};

beforeAll(async () => {
  let llm: Pipeline['llm'];
  ({ db, llm, startRun } = await loadPipeline());
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  app = appOf(registerQuestions(noCheck));
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  cfg = (await import('../src/server/config.js')).getConfig();
  setWorld(world);
  const usage = { inputTokens: 100, outputTokens: 40, costUsd: 0.0001 };
  const decide = vi.mocked(llm.decide).getMockImplementation()!;
  vi.mocked(llm.decide).mockImplementation((opts) => counted('jev', () => decide(opts)));
  const chat = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    if (opts.model === 'test/reconciler') {
      return counted('reconciler', async () => ({
        model: opts.model,
        usage,
        text: JSON.stringify({ groups: [], names: [], sections: [{ title: '', statements: [{ text: 'A.', findings: [] }] }] }),
      }));
    }
    if (opts.system?.startsWith('You are the filtering editor')) return counted('digestReader', () => chat(opts));
    if (opts.model !== 'test/reader') return chat(opts);
    return counted('questionReader', async () => {
      const { posts: given } = JSON.parse(opts.user.split('\n\nYour previous answer was rejected')[0]!) as { posts: { post: number; text: string }[] };
      const findings = given.map((p) => ({ post: p.post, quote: wholeWords(p.text, 0, 20), translation: 't', values: { Topic: 'bank' } }));
      return { model: opts.model, usage, text: JSON.stringify({ findings }) };
    });
  });
});

/** A walk and a question of its selection, with as many requests at once as llm.maxConcurrency says. */
async function walkAndAsk(maxConcurrency: number) {
  cfg.llm.maxConcurrency = maxConcurrency;
  for (const kind of Object.keys(most) as Kind[]) most[kind] = 0;
  const project = db.createProject({
    name: `At once ${maxConcurrency}`,
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'harbour life', coverage: ['walls'], sections: ['What happened'], sourceNote: '', filterRules: [] },
    seeds: [world.channels.alpha!].map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings: { depth: 2, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
  });
  const walk = await waitForRun(db, (await startRun(project.id)).runId);
  expect(walk.status, walk.error ?? '').toBe('done');
  // Little room for the reconciler, so that it has more than one request to send.
  const room = cfg.llm.writerMaxInputChars;
  cfg.llm.writerMaxInputChars = 2000;
  try {
    const res = await app.inject({
      method: 'POST',
      url: `/api/selections/${walk.selectionId}/analyses`,
      payload: { question: 'Who speaks about the wall?', columns: [{ name: 'Topic', description: 'what it is about', type: 'text' }] },
    });
    expect(res.statusCode, res.body).toBe(202);
    await waitForRun(db, (res.json() as { runId: string }).runId);
  } finally {
    cfg.llm.writerMaxInputChars = room;
  }
}

describe('requests at once', () => {
  it('are twice as many for the readers as llm.maxConcurrency, and no more for Jev and the reconciler', async () => {
    await walkAndAsk(4);
    const { reconciler, ...others } = most;
    expect(others).toEqual({ jev: 4, digestReader: 8, questionReader: 8 });
    // Its requests are several here, and how many depends on the findings: together, but never more than 4.
    expect(reconciler).toBeGreaterThan(1);
    expect(reconciler).toBeLessThanOrEqual(4);
  });

  it('stay one at a time, the readers too, where llm.maxConcurrency is 1', async () => {
    await walkAndAsk(1);
    expect(most).toEqual({ jev: 1, digestReader: 1, questionReader: 1, reconciler: 1 });
  });
});
