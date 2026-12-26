// The job of a scope check, of either kind.

import { runJob, type RunLedger } from '../runs.js';
import type { Id } from '../../shared/types.js';
import { keepNoteOfRun } from './linked.js';

/**
 * What a question or a digest needs of its check stays with it (#148). The note is kept before the end
 * event, because a page may ask for it as soon as it sees that event.
 */
export const runCheckJob = (runId: Id, work: (ledger: RunLedger) => Promise<void>): void => runJob(runId, work, { ended: () => keepNoteOfRun(runId) });
