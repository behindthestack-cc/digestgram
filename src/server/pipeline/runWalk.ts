// The job of a walk, of “Run now” and of a refresh alike.

import { noteReadEnded } from '../db/collections.js';
import { collectionOfRun } from '../db/runs.js';
import { runJob, type Around } from '../runs.js';
import { walkLedger, type WalkLedger } from './walkLedger.js';
import type { Id } from '../../shared/types.js';

/**
 * A walk that failed or was cancelled ended its reading with its run; a finished one noted it already,
 * and the first note stays.
 */
export const runWalk = (runId: Id, work: (ledger: WalkLedger) => Promise<void>, around: Pick<Around, 'printWholeCrash'> = {}): void =>
  runJob(runId, (ledger) => work(walkLedger(ledger, runId)), { ...around, ending: () => noteReadEnded(collectionOfRun(runId)) });
