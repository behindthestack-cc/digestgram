import fs from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline } from './fixtures/bubble.js';
import type { WalkTopicCost } from '../src/shared/walkTopic.js';

/** What "Run now" says before the start about the second question (#92). */

const WALK = { topicStatement: 'harbour life', coverage: [] };
const post = (n: number) => ({ text: `update ${n} ${Array.from({ length: 12 }, (_, i) => `w${(n * 37 + i * (n + 11)) % 997}`).join(' ')}`, views: 1000 });
const PRICE = 0.000001;

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let app: FastifyInstance;

beforeAll(async () => {
  fs.writeFileSync(process.env.CONFIG_PATH!, patchedConfig());
  let llm: Pipeline['llm'];
  ({ db, llm, startRun } = await loadPipeline());
  // The prices come from the answer below, read as the app reads it: the fake of the models has none.
  vi.mocked(llm.listModels).mockImplementation((await vi.importActual<typeof llm>('../src/server/llm.js')).listModels);
  app = (await import('../src/server/api.js')).buildApp();
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ data: [{ id: 'typesafe/jev-1.14', name: 'Jev', pricing: { prompt: String(PRICE), completion: '0' } }] }), { status: 200 }));
  setWorld({
    channels: { alpha: channel('1', 'alpha', 'Alpha') },
    similar: { alpha: [] },
    posts: { alpha: Array.from({ length: 40 }, (_, i) => post(i + 1)) },
  });
});

const project = (walkTopic?: typeof WALK, filterRules: string[] = []) =>
  db.createProject({
    name: 'Harbours',
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'tariff decisions', coverage: [], filterRules },
    seeds: [{ tgId: '1', username: 'alpha', title: 'Alpha', participants: 1 }],
    settings: { depth: 0, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
    walkTopic,
  });
const costOf = async (id: string) =>
  (await app.inject({ method: 'GET', url: `/api/projects/${id}/walk-topic-cost` })).json() as { cost: WalkTopicCost | null };

describe('the cost of the second question, before the start', () => {
  it('is nothing to say for a project without a walk topic, or with one that asks the same', async () => {
    expect((await costOf(project().id)).cost).toBeNull();
    expect((await costOf(project({ topicStatement: 'tariff decisions', coverage: [] }).id)).cost).toBeNull();
    expect((await app.inject({ method: 'GET', url: '/api/projects/nope/walk-topic-cost' })).statusCode).toBe(404);
  });

  it('is told per 1,000 posts of the longest text Jev reads while the project has no run', async () => {
    const { cost } = await costOf(project(WALK).id);
    expect(cost).toMatchObject({ basis: 'longest_posts', posts: 1000, model: 'typesafe/jev-1.14', charsPerPost: 900 });
    // 1,000 posts of 900 characters at 0.275 tokens a letter are about 250,000 tokens, plus the questions.
    expect(cost!.costUsd).toBeGreaterThan(250_000 * PRICE);
    expect(cost!.costUsd).toBeLessThan(1_000_000 * PRICE);
  });

  it('rests on the posts of the last run once there is one, and is what that run expected of its own second question', async () => {
    const p = project(WALK);
    const { runId } = await startRun(p.id);
    const run = await waitForRun(db, runId);
    const { cost } = await costOf(p.id);
    expect(cost).toMatchObject({ basis: 'last_run', posts: run.stats.funnel.postsAfterPrefilter, runAt: run.createdAt });
    expect(cost!.costUsd).toBeGreaterThan(0);
    expect(cost!.costUsd).toBeCloseTo(run.stats.estimate!.costUsd!, 9);
  });

  it('still rests on the last run when one of its two selections was deleted', async () => {
    for (const which of ['walk', 'criteria'] as const) {
      const p = project(WALK);
      const run = await waitForRun(db, (await startRun(p.id)).runId);
      const url = `/api/selections/${which === 'walk' ? run.stats.walkTopic!.selectionId : run.selectionId}`;
      const { token } = (await app.inject({ method: 'GET', url: `${url}/deletion` })).json() as { token: string };
      expect((await app.inject({ method: 'DELETE', url, payload: { token } })).statusCode).toBe(200);
      expect((await costOf(p.id)).cost, which).toMatchObject({ basis: 'last_run', posts: run.stats.funnel.postsAfterPrefilter });
    }
  });
});
