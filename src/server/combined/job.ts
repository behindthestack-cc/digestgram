// Combining two selections: a job, and so a run. It asks no model and no Telegram. Of two different
// collections it first makes a merged one, or takes the one there is, and then the selection (#160).

import { setImmediate } from 'node:timers/promises';
import * as db from '../db.js';
import { createCombineRun, sidePosts, writeCombined } from '../db/combined.js';
import { mergeInto, mergeUnderWay } from '../combine/job.js';
import { collectionRow } from '../combine/read.js';
import { runJob, type RunLedger } from '../runs.js';
import { appVersion } from '../version.js';
import { isIn, madeName, type CombineOperation } from '../../shared/combine.js';
import type { Id } from '../../shared/types.js';
import { countWords, shortened } from '../../shared/words.js';
import { targetOf } from './preview.js';
import { combinationRecord, keptKeys } from './record.js';
import { unaskedSnapshot } from '../selections/unasked.js';
import type { SideRow } from './sides.js';
import { heldAtStop } from '../stop.js';

const MADE_NAME_CHARS = 120;

export interface CombineRequest {
  sides: [SideRow, SideRow];
  operation: CombineOperation;
  names: [string, string];
  /** The short names of the two collections, for a merge. */
  collectionNames: [string, string];
  name?: string;
}

export function startCombine(request: CombineRequest): Id {
  const [a, b] = request.sides;
  const stats = db.emptyStats();
  stats.appVersion = appVersion();
  stats.combine = {
    sides: [a.id, b.id],
    collections: [a.collectionId, b.collectionId],
    operation: request.operation,
    names: request.names,
    collectionNames: request.collectionNames,
    ...(request.name ? { name: request.name } : {}),
  };
  const runId = createCombineRun(a.projectId, stats);
  runJob(runId, (ledger) => combine(ledger, runId, request));
  return runId;
}

/** The collection to make the selection in, merging the two where there is none; null when cancelled. */
async function collectionFor(ledger: RunLedger, runId: Id, request: CombineRequest): Promise<Id | null> {
  const [a, b] = request.sides;
  for (;;) {
    const there = targetOf(a, b);
    if (there) return there;
    const merging = mergeUnderWay([a.collectionId, b.collectionId]);
    if (!merging) break;
    ledger.event('log', 'info', 'Waiting for the merge of these two collections that another run is making');
    // Whether it went well or not is seen by looking again.
    await merging.catch(() => null);
    if (ledger.cancelRequested()) return null;
  }
  ledger.phase('merge');
  const sources = request.sides.map((side, i) => ({ row: collectionRow(side.collectionId)!, shortName: request.collectionNames[i]! }));
  return mergeInto(ledger, a.projectId, runId, sources);
}

async function combine(ledger: RunLedger, runId: Id, request: CombineRequest): Promise<void> {
  const [a, b] = request.sides;
  const collectionId = await collectionFor(ledger, runId, request);
  if (collectionId === null) return ledger.cancelled();
  ledger.phase('combine');
  await setImmediate();
  if (ledger.cancelRequested()) return ledger.cancelled();
  // In turns, so that the server goes on answering between them.
  const first = sidePosts(a.id);
  await setImmediate();
  const posts: [typeof first, typeof first] = [first, sidePosts(b.id)];
  await setImmediate();
  const kept = keptKeys(collectionId, (key) => isIn(request.operation, posts[0].get(key)?.state ?? 'never', posts[1].get(key)?.state ?? 'never'));
  await setImmediate();
  const combination = combinationRecord(request.operation, request.sides, request.names, posts, collectionId, kept);
  const own = shortened(madeName(combination), MADE_NAME_CHARS);
  const made = await writeCombined({
    mayStore: heldAtStop,
    runId,
    collectionId,
    sides: [a.id, b.id],
    operation: request.operation,
    snapshot: unaskedSnapshot(combination),
    name: request.name ?? own,
    madeName: own,
    posts,
  });
  ledger.count((stats) => {
    stats.combine = { ...stats.combine!, posts: made.kept };
    Object.assign(stats.funnel, { postsFetched: made.posts, postsAfterPrefilter: made.posts, postsAfterJev: made.kept });
  });
  ledger.done(`Selection ready: ${countWords(ledger.stats.combine!.posts ?? 0, 'post')} in the combination`);
}
