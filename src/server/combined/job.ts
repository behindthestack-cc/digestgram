// Combining two selections: a job, and so a run. It asks no model and no Telegram. Of two different
// collections it first makes a merged one, or takes the one there is, and then the selection (#160).

import { setImmediate } from 'node:timers/promises';
import * as db from '../db.js';
import { createCombineRun, sidePosts, writeCombined } from '../db/combined.js';
import { mergeInto } from '../combine/job.js';
import { collectionRow } from '../combine/read.js';
import { runJob } from '../pipeline/runJob.js';
import type { RunLedger } from '../pipeline/runLedger.js';
import { appVersion } from '../version.js';
import { errorMessage } from '../util.js';
import { isIn, type CombineOperation } from '../../shared/combine.js';
import type { Id } from '../../shared/types.js';
import { targetOf } from './preview.js';
import { combinationRecord, keptKeys, madeName, snapshotOf } from './record.js';
import type { SideRow } from './sides.js';

export interface CombineRequest {
  sides: [SideRow, SideRow];
  operation: CombineOperation;
  names: [string, string];
  /** The short names of the two collections, for a merge. */
  collectionNames: [string, string];
  name?: string;
}

/** Merges under way, by the two collections, so that two requests make one merged collection. */
const merging = new Map<string, Promise<Id | null>>();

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
  const key = [a.collectionId, b.collectionId].sort().join(' ');
  for (;;) {
    const there = targetOf(a, b);
    if (there) return there;
    const under = merging.get(key);
    if (under) {
      ledger.event('log', 'info', 'Waiting for the merge of these two collections that another combination is making');
      // Whether it went well or not is seen by looking again.
      await under.catch(() => null);
      if (ledger.cancelRequested()) return null;
      continue;
    }
    ledger.phase('merge');
    const sources = request.sides.map((side, i) => ({ row: collectionRow(side.collectionId)!, shortName: request.collectionNames[i]! }));
    const made = mergeInto(ledger, a.projectId, runId, sources);
    merging.set(key, made);
    try {
      return await made;
    } finally {
      merging.delete(key);
    }
  }
}

async function combine(ledger: RunLedger, runId: Id, request: CombineRequest): Promise<void> {
  const [a, b] = request.sides;
  const wasThere = targetOf(a, b) !== null;
  const collectionId = await collectionFor(ledger, runId, request);
  if (collectionId === null) return ledger.cancelled();
  try {
    ledger.phase('combine');
    ledger.combined({ merged: !wasThere });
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
    const own = madeName(combination);
    const made = await writeCombined({
      runId,
      collectionId,
      sides: [a.id, b.id],
      operation: request.operation,
      snapshot: snapshotOf(combination),
      name: request.name ?? own,
      madeName: own,
      posts,
    });
    ledger.combined({ posts: made.posts, kept: made.kept });
    ledger.done(null);
  } catch (err) {
    if (!wasThere) {
      throw new Error(
        `The two collections were merged into a new one, which is kept, but the selection couldn’t be made: ${errorMessage(err)} Combining again uses that collection.`,
      );
    }
    throw err;
  }
}
