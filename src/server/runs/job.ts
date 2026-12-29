// What every job does around its work, whatever it makes.

import { setImmediate } from 'node:timers/promises';
import { holdingSource } from '../models/roles.js';
import { asJob, heldAtStop } from '../stop.js';
import { errorMessage } from '../util.js';
import { openRunLedger, type Around, type RunLedger } from './ledger.js';
import type { Id } from '../../shared/types.js';

/** Starts the work of a job whose run is stored, and returns at once. The work ends the run; an error in it fails the run. */
export function runJob(runId: Id, work: (ledger: RunLedger) => Promise<void>, around?: Around): void {
  void holdingSource(() => asJob(() => execute(runId, work, around))).catch((err) => {
    console.error(`[run ${runId}] crashed:`, around?.printWholeCrash ? err : errorMessage(err));
  });
}

async function execute(runId: Id, work: (ledger: RunLedger) => Promise<void>, around?: Around): Promise<void> {
  const ledger = openRunLedger(runId, around);
  try {
    // Let the request be answered first, so that a cancel right after it is seen.
    await setImmediate();
    await heldAtStop();
    await work(ledger);
  } catch (err) {
    ledger.fail(errorMessage(err));
  } finally {
    ledger.release();
  }
}
