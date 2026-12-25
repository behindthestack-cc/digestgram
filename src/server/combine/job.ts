// Merging collections: a job, and so a run. It asks no model and no Telegram, and makes the whole
// collection or nothing (#159).

import { setImmediate } from 'node:timers/promises';
import * as db from '../db.js';
import { createMergeRun } from '../db/mergeRuns.js';
import { writeMerged } from '../db/mergedWrite.js';
import { runJob } from '../pipeline/runJob.js';
import type { RunLedger } from '../pipeline/runLedger.js';
import { appVersion } from '../version.js';
import type { Id } from '../../shared/types.js';
import { mergeReads } from './merge.js';
import { lowest, readForMerge, type CollectionRow, type Read } from './read.js';
import { mergedSnapshot } from './snapshot.js';

export interface MergeSource {
  row: CollectionRow;
  shortName: string;
}

export function startMerge(projectId: Id, sources: MergeSource[]): Id {
  const stats = db.emptyStats();
  stats.appVersion = appVersion();
  stats.merge = { sources: sources.map((s) => s.row.id), names: sources.map((s) => s.shortName) };
  const runId = createMergeRun(projectId, stats);
  runJob(runId, (ledger) => merge(ledger, projectId, runId, sources));
  return runId;
}

async function merge(ledger: RunLedger, projectId: Id, runId: Id, sources: MergeSource[]): Promise<void> {
  ledger.phase('merge');
  const reads: Read[] = [];
  for (const { row, shortName } of sources) {
    ledger.event('log', 'info', `Reading the posts of “${shortName}” (${reads.length + 1} of ${sources.length})`);
    reads.push(await readForMerge(row, shortName));
    ledger.checkpoint();
    await setImmediate();
    if (ledger.cancelRequested()) return ledger.cancelled();
  }
  ledger.event('log', 'info', 'Putting the posts together');
  const merged = mergeReads(reads);
  await setImmediate();
  const walks = reads.flatMap((r) => lowest(r.node));
  await writeMerged({
    projectId,
    runId,
    sources: reads,
    merged,
    status: reads.some((r) => r.node.status !== 'finished') ? 'incomplete' : 'finished',
    snapshot: JSON.stringify(mergedSnapshot(walks)),
    readAt: walks.map((w) => w.readAt).sort().at(-1)!,
  });
  ledger.merged(merged.posts.length, merged.channels.length);
  ledger.done(null);
}
