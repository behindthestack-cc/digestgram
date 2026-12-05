import { afterEach, beforeAll, describe, it, vi } from 'vitest';

// The fixture computes `now` when it is imported, so freeze Date first. Only Date is faked.
vi.hoisted(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2025-03-14T12:00:00Z'));
});

import { defaultWorld, loadPipeline, setWorld, type Pipeline } from './fixtures/bubble.js';
import { recorded, runScenario, runningRunId, STAGE_NEVER } from './helpers/runLedgerOracle.js';

/**
 * The run-ledger golden oracle (spec #14): the run row as written phase by phase, the final
 * row and the event stream, including cancel requests and a failure after the filter stage.
 * The renderer failure lives in run.ledger.render.golden.test.ts (its mock is per file).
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

type Fn = (...args: never[]) => unknown;

describe('run ledger golden oracle', () => {
  let pipeline: Pipeline;
  let cancelRun: (id: string) => void;
  const restores: (() => void)[] = [];

  beforeAll(async () => {
    pipeline = await loadPipeline();
    cancelRun = (await import('../src/server/pipeline/run.js')).cancelRun;
  });
  afterEach(() => {
    while (restores.length) restores.pop()?.();
  });

  /**
   * Wrap a fixture mock: when `match` accepts the call, `action` fires once (before delegating),
   * then the call carries on with the fixture's own behaviour.
   */
  function trigger<F extends Fn>(mock: ReturnType<typeof vi.mocked<F>>, match: (...args: Parameters<F>) => boolean, action: () => void): void {
    const original = mock.getMockImplementation() as F;
    let fired = false;
    mock.mockImplementation(((...args: Parameters<F>) => {
      if (!fired && match(...args)) {
        fired = true;
        action();
      }
      return original(...args);
    }) as F);
    restores.push(() => mock.mockImplementation(original));
  }

  const cancelIt = () => cancelRun(runningRunId(pipeline.db));

  async function tg() {
    return vi.mocked(await import('../src/server/telegram.js'));
  }

  const scenario = (name: string, config: [string, string][], beforeStart?: () => Promise<void>) =>
    it(name, { timeout: 30_000 }, async () => {
      setWorld(defaultWorld);
      await beforeStart?.();
      await runScenario(pipeline, name, config);
    });

  scenario('fixture-run', []);
  scenario('stage-never', [STAGE_NEVER]);

  scenario('cancel-during-read', [], async () => {
    trigger((await tg()).fetchPosts, (ch) => (ch as { username: string }).username === 'beta', cancelIt);
  });

  scenario('cancel-during-jev', [], async () => {
    trigger(vi.mocked(pipeline.llm.decide), () => true, cancelIt);
  });

  scenario('cancel-during-expansion', [], async () => {
    trigger((await tg()).similarChannels, (ch) => (ch as { username: string }).username === 'beta', cancelIt);
  });

  scenario('cancel-after-walk', [], async () => {
    trigger(vi.mocked(pipeline.llm.chat), (opts) => (opts as { model: string }).model === 'test/writer', cancelIt);
  });

  scenario('writer-fails', [], async () => {
    const chat = vi.mocked(pipeline.llm.chat);
    const original = chat.getMockImplementation() as (opts: { model: string }) => unknown;
    chat.mockImplementation((async (opts: { model: string }) => {
      if (opts.model === 'test/writer') throw new Error('writer failed on purpose');
      return original(opts);
    }) as never);
    restores.push(() => chat.mockImplementation(original as never));
  });

  // Not one of the cancel or failure scenarios: the similar-channels call for beta throws, so its
  // expansion is refused. It is stored as gated_out but is not counted as gated out in the funnel.
  scenario('expansion-refused', [], async () => {
    const similar = (await tg()).similarChannels;
    const original = similar.getMockImplementation() as (ch: { username: string }, limit: number) => unknown;
    similar.mockImplementation((async (ch: { username: string }, limit: number) => {
      if (ch.username === 'beta') throw new Error('similar channels unavailable on purpose');
      return original(ch, limit);
    }) as never);
    restores.push(() => similar.mockImplementation(original as never));
  });

  // A cancel request recorded inside the first filter-model chat call, after the walk: ignored.
  scenario('cancel-during-filter', [], async () => {
    trigger(vi.mocked(pipeline.llm.chat), (opts) => (opts as { model: string }).model === 'test/filter', cancelIt);
  });
});
