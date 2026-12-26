// The job of a walk, of “Run now” and of a refresh alike.

import { noteReadEnded } from '../db/collections.js';
import { collectionOfRun } from '../db/runs.js';
import { runJob, type Around, type RunLedger } from '../runs.js';
import type { Id } from '../../shared/types.js';

/**
 * A walk that failed or was cancelled ended its reading with its run; a finished one noted it already,
 * and the first note stays.
 */
export const runWalk = (runId: Id, work: (ledger: RunLedger) => Promise<void>, around: Pick<Around, 'printWholeCrash'> = {}): void =>
  runJob(runId, work, { ...around, ending: () => noteReadEnded(collectionOfRun(runId)) });
