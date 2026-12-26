// What the start of the server does with the runs that a stopped one left, joined to the scope check
// here because the runs module imports no feature (ADR 0010).

import { checksToStart, closeChecksToStart } from './db/runChecks.js';
import { getRun } from './db/runs.js';
import { failRunningRuns } from './runs.js';
import { keepNoteOfRun } from './scopeCheck/linked.js';

export const failInterruptedRuns = (): void =>
  failRunningRuns({
    waiting: checksToStart,
    close: closeChecksToStart,
    ended: (runId) => {
      // What a question or a digest needs of its check stays with it (#148).
      if (getRun(runId)?.stats.scopeCheckId) keepNoteOfRun(runId);
    },
  });
