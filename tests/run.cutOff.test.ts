import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { RunSummary } from '../src/shared/types.js';
import { defaultWorld, loadPipeline, setWorld, waitForRun, type Pipeline } from './fixtures/bubble.js';
import { appOf } from './helpers/appOf.js';

/** A run whose writer stays cut off (#99): what the user reads, what it cost and what can still be done. */

let pipeline: Pipeline;
let app: FastifyInstance;

beforeAll(async () => {
  pipeline = await loadPipeline();
  const { registerRuns } = await import('../src/server/api/runs.js');
  const { registerAnalyses } = await import('../src/server/analyses/routes.js');
  app = appOf(registerRuns, registerAnalyses);
  setWorld(defaultWorld);
});

const PAID = { inputTokens: 1000, outputTokens: 16_000, costUsd: 0.08 };

describe('a writer that stays cut off', () => {
  it('fails the run with the way out, charges both calls, and the selection can be written from again', async () => {
    const chatImpl = vi.mocked(pipeline.llm.chat).getMockImplementation()!;
    vi.mocked(pipeline.llm.chat).mockImplementation(async (opts) =>
      opts.model === 'test/writer'
        ? { model: opts.model, text: '{"title":"Half', usage: PAID, cutOff: { maxTokens: opts.maxTokens ?? null } }
        : chatImpl(opts),
    );
    const project = pipeline.db.createProject({
      name: 'Cut off',
      brief: { description: 'Central banks', answers: [], keywords: [], topicStatement: 'Central bank policy', exclusions: [] },
      seeds: [{ tgId: '1', username: 'alpha', title: 'Alpha', participants: 50_000 }],
      settings: { depth: 0, lookbackHours: 720, postsPerChannel: 50, maxChannelsTotal: 20, maxSimilarPerChannel: 10, language: 'en' },
    });
    const run = await waitForRun(pipeline.db, (await pipeline.startRun(project.id)).runId);

    const writerCalls = vi.mocked(pipeline.llm.chat).mock.calls.map(([o]) => o).filter((o) => o.model === 'test/writer');
    expect(writerCalls.map((o) => o.maxTokens)).toEqual([16000, 32000]);
    expect(run.status).toBe('failed');
    const shown = (await app.inject({ method: 'GET', url: `/api/runs/${run.id}` })).json<{ run: RunSummary }>().run;
    expect(shown.error).toContain('longer than the limit of 32,000 tokens');
    expect(shown.error).toContain('cost $0.16');
    // The filter's call and the two of the writer.
    expect(shown.stats.cost.chatCostUsd).toBeGreaterThanOrEqual(0.16);
    expect(shown.stats.cost.chatOutputTokens).toBeGreaterThanOrEqual(32_000);

    vi.mocked(pipeline.llm.chat).mockImplementation(chatImpl);
    const again = await app.inject({ method: 'POST', url: `/api/selections/${run.selectionId}/digests` });
    expect(again.statusCode).toBe(202);
    const job = await waitForRun(pipeline.db, again.json<{ runId: string }>().runId);
    expect(job.status, job.error ?? '').toBe('done');
  });
});
