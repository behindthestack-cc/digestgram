import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { defaultWorld, loadPipeline, patchedConfig, setWorld, tmp, waitForRun, type Pipeline } from './fixtures/bubble.js';

/**
 * A model call that fails was still paid for when the model answered (#63). `chat` and `chatJson` put
 * that usage on the error; here every stage of a run that catches such an error has to charge it.
 */
describe('a run charges failed model calls', () => {
  let pipeline: Pipeline;
  let chatImpl: NonNullable<ReturnType<ReturnType<typeof vi.mocked<Pipeline['llm']['chat']>>['getMockImplementation']>>;

  const PAID = { inputTokens: 300, outputTokens: 48_000, costUsd: 0.24 };
  const allEmpty = () => Object.assign(new Error('the model returned an empty response'), { usage: PAID });
  const isProofreader = (o: { system?: string }) => Boolean(o.system?.startsWith('You are a proofreader'));

  beforeAll(async () => {
    pipeline = await loadPipeline();
    chatImpl = vi.mocked(pipeline.llm.chat).getMockImplementation() as typeof chatImpl;
    process.env.CONFIG_PATH = path.join(tmp, 'config-failed-calls.yaml');
    fs.writeFileSync(process.env.CONFIG_PATH, patchedConfig([['maxConcurrency: 4', 'maxConcurrency: 1']]));
    (await import('../src/server/config.js')).loadConfig();
    setWorld(defaultWorld);
  });

  afterEach(() => {
    vi.mocked(pipeline.llm.chat).mockImplementation(chatImpl);
  });

  async function run(answer: (opts: Parameters<typeof chatImpl>[0]) => ReturnType<typeof chatImpl> | null = () => null) {
    vi.mocked(pipeline.llm.chat).mockImplementation(async (opts) => (await answer(opts)) ?? chatImpl(opts));
    const project = pipeline.db.createProject({
      name: 'Failed calls',
      brief: { description: 'Central banks', answers: [], keywords: [], topicStatement: 'Central bank policy', exclusions: [] },
      seeds: [{ tgId: '1', username: 'alpha', title: 'Alpha', participants: 50_000 }],
      settings: { depth: 0, lookbackHours: 720, postsPerChannel: 50, maxChannelsTotal: 20, maxSimilarPerChannel: 10, language: 'en' },
    });
    const { runId } = await pipeline.startRun(project.id);
    return waitForRun(pipeline.db, runId);
  }

  /** One filter, one writer and one proofreading call of the fixture. */
  const EACH = { calls: 1, inputTokens: 500, outputTokens: 200, costUsd: 0.0005 };

  function expectChatCost(stats: Awaited<ReturnType<typeof run>>['stats'], goodCalls: number, failed: typeof PAID[]) {
    const sum = (key: keyof typeof PAID) => failed.reduce((n, f) => n + f[key], 0);
    expect(stats.cost.chatCalls).toBe(goodCalls + failed.length);
    expect(stats.cost.chatInputTokens).toBe(goodCalls * EACH.inputTokens + sum('inputTokens'));
    expect(stats.cost.chatOutputTokens).toBe(goodCalls * EACH.outputTokens + sum('outputTokens'));
    expect(stats.cost.chatCostUsd).toBeCloseTo(goodCalls * EACH.costUsd + sum('costUsd'), 10);
    expect(stats.cost.totalUsd).toBeCloseTo(stats.cost.jevCostUsd + stats.cost.chatCostUsd, 10);
  }

  it('from a writer whose attempts all came back empty: the run fails and shows what it cost', async () => {
    const { status, error, stats } = await run((o) => { if (o.model === 'test/writer') throw allEmpty(); return null; });
    expect(status).toBe('failed');
    expect(error).toContain('empty response');
    expectChatCost(stats, 1, [PAID]);
  });

  it('from a writer that never returned a valid document, repair round included', async () => {
    const { status, stats } = await run((o) => (o.model === 'test/writer' ? Promise.resolve({ model: o.model, text: 'not json', usage: PAID }) : null));
    expect(status).toBe('failed');
    expectChatCost(stats, 1, [{ inputTokens: 600, outputTokens: 96_000, costUsd: 0.48 }]);
  });

  it('from a filter batch: the batch fails open and is charged', async () => {
    const { status, stats } = await run((o) => { if (o.model === 'test/filter' && !isProofreader(o)) throw allEmpty(); return null; });
    expect(status).toBe('done');
    expectChatCost(stats, 2, [PAID]);
  });

  it('from the proofreader: the digest stays and the attempts are charged', async () => {
    const { status, stats } = await run((o) => { if (isProofreader(o)) throw allEmpty(); return null; });
    expect(status).toBe('done');
    expectChatCost(stats, 2, [PAID]);
  });

  it('and charges nothing for a call that never got an answer', async () => {
    const { status, stats } = await run((o) => { if (o.model === 'test/writer') throw new Error('unreachable'); return null; });
    expect(status).toBe('failed');
    expectChatCost(stats, 1, []);
  });
});
