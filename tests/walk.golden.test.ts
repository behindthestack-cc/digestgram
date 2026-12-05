import { afterEach, beforeAll, describe, it, vi } from 'vitest';

// The fixture computes `now` when it is imported, so freeze Date first. Only Date is faked.
vi.hoisted(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2025-03-14T12:00:00Z'));
});

import { loadPipeline, type Pipeline } from './fixtures/bubble.js';
import { runWalkScenario, walkScenarios } from './helpers/walkOracle.js';

/**
 * The walk golden oracle (spec #17): per scenario, the ordered log of Telegram calls and
 * pauses, the run row phase by phase, the events, the channel rows, the stored posts with their
 * prefilter and Jev verdicts, and the bubble edges in insertion order.
 */

// Records the run row as read back after every update, not the update's arguments.
vi.mock('../src/server/db.js', async (importOriginal) => {
  const actual = (await importOriginal()) as typeof import('../src/server/db.js');
  const { recorded } = await import('./helpers/runLedgerOracle.js');
  return {
    ...actual,
    updateRun: (...args: Parameters<typeof actual.updateRun>) => {
      actual.updateRun(...args);
      const row = actual.getRun(args[0]);
      if (row) recorded.push({ status: row.status, phase: row.phase, error: row.error, digestId: row.digestId, stats: row.stats });
    },
  };
});

// The real sleep, wrapped in a mock function so every pause enters the ordered call log.
vi.mock('../src/server/util.js', async (importOriginal) => {
  const actual = (await importOriginal()) as typeof import('../src/server/util.js');
  const { recorded } = await import('./helpers/runLedgerOracle.js');
  const { pauseWrites } = await import('./helpers/walkOracle.js');
  return {
    ...actual,
    sleep: vi.fn(async (ms: number) => {
      pauseWrites.push(recorded.length);
      return actual.sleep(ms);
    }),
  };
});

describe('walk golden oracle', () => {
  let pipeline: Pipeline;
  const restores: (() => void)[] = [];

  beforeAll(async () => {
    pipeline = await loadPipeline();
  });
  afterEach(() => {
    while (restores.length) restores.pop()?.();
  });

  async function throwOn(name: 'fetchPosts' | 'similarChannels', username: string, message: string) {
    const mock = vi.mocked(await import('../src/server/telegram.js'))[name] as unknown as ReturnType<typeof vi.fn>;
    const original = mock.getMockImplementation() as (ch: { username: string }, ...rest: unknown[]) => unknown;
    mock.mockImplementation((async (ch: { username: string }, ...rest: unknown[]) => {
      if (ch.username === username) throw new Error(message);
      return original(ch, ...rest);
    }) as never);
    restores.push(() => mock.mockImplementation(original as never));
  }

  for (const { scenario, beforeStart } of walkScenarios()) {
    it(scenario.name, { timeout: 30_000 }, async () => {
      if (beforeStart === 'fetch-throws-b') await throwOn('fetchPosts', 'b', 'posts unavailable on purpose');
      if (beforeStart === 'similar-throws-a') await throwOn('similarChannels', 'a', 'similar channels unavailable on purpose');
      if (beforeStart === 'similar-throws-beta') await throwOn('similarChannels', 'beta', 'similar channels unavailable on purpose');
      await runWalkScenario(pipeline, scenario);
    });
  }
});

