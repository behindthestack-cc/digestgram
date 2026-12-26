// “Run now” with what follows it: the one place that joins the walk, the questions and the scope check.
// Nothing below it imports it (ADR 0010).

import { startWalk, type StartRunOptions, type StartRunResult } from './pipeline/run.js';
import { checkForDigest } from './scopeCheck/ofCriteria.js';
import { askThen, chosenThen } from './thenRun.js';
import type { Id } from '../shared/types.js';

export const startRun = (projectId: Id, options: StartRunOptions = {}): Promise<StartRunResult> =>
  startWalk(projectId, options, { chosenThen, askThen, startCheck: checkForDigest });
