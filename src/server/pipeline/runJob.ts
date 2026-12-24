// What every job does around its work, whatever it makes.

import { setImmediate } from 'node:timers/promises';
import { errorMessage } from '../util.js';
import { openRunLedger, type RunLedger } from './runLedger.js';
import type { Id } from '../../shared/types.js';

/** Starts the work of a job whose run is stored, and returns at once. The work ends the run; an error in it fails the run. */
export function runJob(runId: Id, work: (ledger: RunLedger) => Promise<void>): void {
  void execute(runId, work).catch((err) => {
    console.error(`[run ${runId}] crashed:`, errorMessage(err));
  });
}

async function execute(runId: Id, work: (ledger: RunLedger) => Promise<void>): Promise<void> {
  const ledger = openRunLedger(runId);
  try {
    // Let the request be answered first, so that a cancel right after it is seen.
    await setImmediate();
    await work(ledger);
  } catch (err) {
    ledger.fail(errorMessage(err));
  } finally {
    ledger.release();
  }
}
