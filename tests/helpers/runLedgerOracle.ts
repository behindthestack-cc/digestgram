import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { expect } from 'vitest';
import { defaultWorld, patchedConfig, tmp, waitForRun, type Pipeline } from '../fixtures/bubble.js';

/**
 * Shared machinery of the run-ledger golden tests. Per scenario it records, against
 * tests/golden/run-ledger/<scenario>.json:
 *  - the run row as read back after every database run row update, in call order;
 *  - the final run row and the final channel rows;
 *  - the ordered run_events stream (type, level, message, data).
 * Ids and timestamps are normalised. Set CAPTURE_GOLDEN=1 (scripts/capture-golden.ts) to write
 * the files; without it a missing golden file fails.
 */

const GOLDEN_DIR = path.join(process.cwd(), 'tests', 'golden', 'run-ledger');
const CAPTURE = process.env.CAPTURE_GOLDEN === '1';

const ID_KEYS = new Set(['id', 'runId', 'projectId', 'digestId', 'postId']);
const TIME_KEYS = new Set(['ts', 'createdAt', 'updatedAt', 'startedAt', 'finishedAt', 'durationMs']);

/** Replace ids and timestamps with placeholders, at any depth. Floats are left alone. */
export function normalise(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalise);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== null && v !== undefined && ID_KEYS.has(k)) out[k] = '<id>';
      else if (v !== null && v !== undefined && TIME_KEYS.has(k)) out[k] = '<time>';
      else if (k === 'appVersion' && typeof v === 'string') out[k] = '<app-version>';
      else out[k] = normalise(v);
    }
    return out;
  }
  return value;
}

export const PIN_JEV: [string, string] = ['maxConcurrency: 4', 'maxConcurrency: 1'];

export interface RunRowSnapshot {
  status: string;
  phase: string;
  error: string | null;
  digestId: string | null;
  stats: unknown;
}

/** Collects the run row after each update of its state. Reset it per scenario. */
export const recorded: RunRowSnapshot[] = [];

/** Fills it from the database itself, whichever module writes the row. */
export function recordRows(d: DatabaseSync): void {
  d.function('record_row', { varargs: true }, (status, phase, error, digestId, stats) => {
    recorded.push({ status, phase, error, digestId, stats: JSON.parse(stats as string) } as RunRowSnapshot);
    return null;
  });
  d.exec(`CREATE TEMP TRIGGER row_written AFTER UPDATE OF status, phase, stats_json, error, digest_id ON main.runs
    BEGIN SELECT record_row(NEW.status, NEW.phase, NEW.error, NEW.digest_id, NEW.stats_json); END`);
}

/** The run still `running`: a trigger fires before startRun has returned the id. */
export function runningRunId(db: Pipeline['db']): string {
  const running = db.listRuns().filter((r) => r.status === 'running');
  if (running.length !== 1) throw new Error(`expected exactly one running run, found ${running.length}`);
  return (running[0] as { id: string }).id;
}

export async function runScenario(
  pipeline: Pipeline,
  name: string,
  config: [string, string][],
  beforeStart?: () => void,
): Promise<void> {
  const { db, startRun } = pipeline;
  const file = path.join(tmp, `config-run-ledger-${name}.yaml`);
  fs.writeFileSync(file, patchedConfig([PIN_JEV, ...config]));
  process.env.CONFIG_PATH = file;
  const { loadConfig } = await import('../../src/server/config.js');
  loadConfig();

  const project = db.createProject({
    name: `Ledger ${name}`,
    brief: {
      description: 'Channels about central banks and payments',
      answers: [],
      keywords: ['central bank'],
      topicStatement: 'Central bank policy and payment regulation',
      exclusions: ['memes'],
    },
    seeds: [defaultWorld.channels.alpha!].map((c) => ({ tgId: c.tgId, username: c.username, title: c.title, participants: c.participants })),
    settings: {
      depth: 2,
      lookbackHours: 720,
      postsPerChannel: 50,
      maxChannelsTotal: 20,
      maxSimilarPerChannel: 10,
      language: 'en',
    },
  });

  recorded.length = 0;
  beforeStart?.();
  const { runId } = await startRun(project.id);
  const run = await waitForRun(db, runId);

  const actual = normalise({
    rowsWritten: recorded,
    finalRow: { status: run.status, phase: run.phase, error: run.error, digestId: run.digestId, stats: run.stats },
    channels: db.listChannels(db.collectionOfRun(runId)).map((c) => ({ username: c.username, depth: c.depth, status: c.status, score: c.score, reason: c.reason, stats: c.stats })),
    events: db.listEvents(runId).map(({ type, level, message, data }) => ({ type, level, message, data })),
  });
  const text = JSON.stringify(actual, null, 2) + '\n';

  const goldenFile = path.join(GOLDEN_DIR, `${name}.json`);
  if (CAPTURE) {
    fs.mkdirSync(GOLDEN_DIR, { recursive: true });
    fs.writeFileSync(goldenFile, text);
    return;
  }
  if (!fs.existsSync(goldenFile)) {
    throw new Error(`Golden file missing: ${goldenFile}. Capture it with scripts/capture-golden.ts.`);
  }
  expect(JSON.parse(text)).toEqual(JSON.parse(fs.readFileSync(goldenFile, 'utf8')));
}
