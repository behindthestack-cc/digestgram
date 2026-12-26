// What the start of the server does with the runs that an earlier one was stopped under.

import { withDatabaseToItself } from '../db/parts.js';
import { getRun, runningRunIds, updateRun } from '../db/runs.js';
import { publish } from './events.js';
import { publishEnd } from './ledger.js';
import type { Id } from '../../shared/types.js';

export const INTERRUPTED_MESSAGE = 'The server stopped during this run.';

/** What the start of the server has to know of the features. */
export interface AtStart {
  /** Whether a check is waiting to start. */
  waiting(): boolean;
  /** Says of those why they never started. */
  close(why: string): void;
  /** Called for every interrupted run, after its row and before its end event. */
  ended(runId: Id): void;
}

/**
 * Mark every run that says it is running as failed. Only for the start of the server, before it
 * takes requests: such a run is then one that an earlier server was stopped under. While another
 * program has the database open, it may be that of a living server, and nothing is changed.
 */
export function failRunningRuns(atStart: AtStart): void {
  if (runningRunIds().length === 0 && !atStart.waiting()) return;
  // Asked again inside: only now can no other server add or finish a run.
  const alone = withDatabaseToItself(() => {
    runningRunIds().forEach((runId) => markInterrupted(runId, atStart));
    atStart.close('The server stopped before the check could start.');
  });
  if (!alone) {
    console.log(
      'Another program has the database open, so runs that say they are running were left as they are. ' +
        'They are marked as failed at a start when nothing else has it open.',
    );
  }
}

/** The events and the end of a failed run, without a finish time or duration: nobody knows when it stopped. */
function markInterrupted(runId: Id, atStart: AtStart): void {
  const stats = getRun(runId)!.stats;
  publish(runId, { type: 'error', level: 'error', message: INTERRUPTED_MESSAGE });
  updateRun(runId, { status: 'failed', phase: 'failed', error: INTERRUPTED_MESSAGE });
  atStart.ended(runId);
  publishEnd(runId, 'failed', stats, INTERRUPTED_MESSAGE, null);
}
