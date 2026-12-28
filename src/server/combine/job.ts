// Merging collections: a job, and so a run. It asks no model and no Telegram, and makes the whole
// collection or nothing (#159).

import { setImmediate } from 'node:timers/promises';
import * as db from '../db.js';
import { createMergeRun } from '../db/mergeRuns.js';
import { writeMerged } from '../db/mergedWrite.js';
import { runJob, type RunLedger } from '../runs.js';
import { appVersion } from '../version.js';
import type { Id } from '../../shared/types.js';
import { countWords } from '../../shared/words.js';
import { mergeReads } from './merge.js';
import { lowest, readForMerge, type CollectionRow, type Read } from './read.js';
import { mergedSnapshot } from './snapshot.js';
import { heldAtStop } from '../stop.js';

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
  if ((await mergeInto(ledger, projectId, runId, sources)) === null) return ledger.cancelled();
  const merged = ledger.stats.merge!;
  ledger.done(`Collections merged: ${countWords(merged.posts ?? 0, 'post')} from ${countWords(merged.channels ?? 0, 'channel')}`);
}

/** Merges under way by the collections they put together, whichever job makes them. */
const underWay = new Map<string, Promise<Id | null>>();
const keyOf = (collectionIds: Id[]) => [...collectionIds].sort().join(' ');

/** The merge of exactly these collections that is being made right now. */
export const mergeUnderWay = (collectionIds: Id[]): Promise<Id | null> | undefined => underWay.get(keyOf(collectionIds));

/** Makes the merged collection; null when the job was cancelled. The combination of selections (#160) merges with it too. */
export function mergeInto(ledger: RunLedger, projectId: Id, runId: Id, sources: MergeSource[]): Promise<Id | null> {
  const key = keyOf(sources.map((s) => s.row.id));
  const made = readAndWrite(ledger, projectId, runId, sources);
  const forget = () => void (underWay.get(key) === made && underWay.delete(key));
  made.then(forget, forget);
  underWay.set(key, made);
  return made;
}

async function readAndWrite(ledger: RunLedger, projectId: Id, runId: Id, sources: MergeSource[]): Promise<Id | null> {
  const reads: Read[] = [];
  for (const { row, shortName } of sources) {
    ledger.event('log', 'info', `Reading the posts of “${shortName}” (${reads.length + 1} of ${sources.length})`);
    reads.push(await readForMerge(row, shortName));
    ledger.checkpoint();
    await setImmediate();
    if (ledger.cancelRequested()) return null;
  }
  ledger.event('log', 'info', 'Putting the posts together');
  const merged = mergeReads(reads);
  await setImmediate();
  const walks = reads.flatMap((r) => lowest(r.node));
  const id = await writeMerged({
    mayStore: heldAtStop,
    projectId,
    runId,
    sources: reads,
    merged,
    status: reads.some((r) => r.node.status !== 'finished') ? 'incomplete' : 'finished',
    snapshot: JSON.stringify(mergedSnapshot(walks)),
    readAt: walks.map((w) => w.readAt).sort().at(-1)!,
  });
  ledger.count((stats) => {
    if (stats.merge) stats.merge = { ...stats.merge, posts: merged.posts.length, channels: merged.channels.length };
  });
  return id;
}
