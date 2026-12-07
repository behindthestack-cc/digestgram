import { beforeAll, describe, expect, it, vi } from 'vitest';
import { loadPipeline, waitForRun, type Pipeline } from './fixtures/bubble.js';

/** A run's window: an optional per-run lookbackHours, recorded in the run's stats. */
describe('a run reads its own window', () => {
  let pipeline: Pipeline;
  let telegram: typeof import('../src/server/telegram.js');

  beforeAll(async () => {
    pipeline = await loadPipeline();
    telegram = await import('../src/server/telegram.js');
  });

  function project(lookbackHours: number) {
    return pipeline.db.createProject({
      name: `Window ${lookbackHours}`,
      brief: {
        description: 'Channels about central banks',
        answers: [],
        keywords: [],
        topicStatement: 'Central bank policy',
        exclusions: [],
      },
      seeds: [{ tgId: '1', username: 'alpha', title: 'Alpha', participants: 50_000 }],
      settings: { depth: 0, lookbackHours, postsPerChannel: 50, maxChannelsTotal: 20, maxSimilarPerChannel: 10, language: 'en' },
    });
  }

  async function sinceHoursOfFirstRead(start: () => Promise<{ runId: string }>) {
    vi.mocked(telegram.fetchPosts).mockClear();
    const before = Date.now();
    const { runId } = await start();
    const run = await waitForRun(pipeline.db, runId);
    const opts = vi.mocked(telegram.fetchPosts).mock.calls[0]?.[1] as unknown as { sinceUnix: number };
    return { run, hours: Math.round((before / 1000 - opts.sinceUnix) / 3600) };
  }

  it('uses the project lookback and records it when the run has no override', async () => {
    const p = project(48);
    const { run, hours } = await sinceHoursOfFirstRead(() => pipeline.startRun(p.id));
    expect(hours).toBe(48);
    expect(run.stats.lookbackHours).toBe(48);
  });

  it('reads the run own window, records it and leaves the project alone', async () => {
    const p = project(48);
    const { run, hours } = await sinceHoursOfFirstRead(() => pipeline.startRun(p.id, { lookbackHours: 336 }));
    expect(hours).toBe(336);
    expect(run.stats.lookbackHours).toBe(336);
    expect(pipeline.db.getProject(p.id)?.settings.lookbackHours).toBe(48);
  });

  it('refuses a window outside the project setting bounds', async () => {
    const p = project(48);
    await expect(pipeline.startRun(p.id, { lookbackHours: 0 })).rejects.toThrow();
    await expect(pipeline.startRun(p.id, { lookbackHours: 24 * 90 + 1 })).rejects.toThrow();
    await expect(pipeline.startRun(p.id, { lookbackHours: 1.5 })).rejects.toThrow();
  });

  it('reads an old run, stored without lookbackHours, unchanged', () => {
    const p = project(48);
    const stats = { ...pipeline.db.emptyStats(), models: { planner: 'p', filter: 'f', writer: 'w', jev: 'j' } };
    const id = pipeline.db.createRun(p.id, stats);
    const run = pipeline.db.getRun(id);
    expect(run?.stats).not.toHaveProperty('lookbackHours');
    expect(run?.stats).toEqual(stats);
  });
});
