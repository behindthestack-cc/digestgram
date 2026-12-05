import { beforeAll, describe, it, vi } from 'vitest';

vi.hoisted(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2025-03-14T12:00:00Z'));
});

import { defaultWorld, loadPipeline, setWorld, type Pipeline } from './fixtures/bubble.js';
import { runScenario } from './helpers/runLedgerOracle.js';

/** The run-ledger golden for a failing digest renderer. Its own file: the mock is per file. */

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

vi.mock('../src/server/pipeline/renderer.js', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    renderDigestHtml: () => {
      throw new Error('render failed on purpose');
    },
  };
});

describe('run ledger golden oracle: render failure', () => {
  let pipeline: Pipeline;
  beforeAll(async () => {
    pipeline = await loadPipeline();
  });

  it('render-fails', { timeout: 30_000 }, async () => {
    setWorld(defaultWorld);
    await runScenario(pipeline, 'render-fails', []);
  });
});
