// What the record of a walk needs beyond that of any run.

import { createRun as storeRun, emptyStats, type RunSnapshots } from '../db/runs.js';
import { appVersion } from '../version.js';
import type { RunThen } from '../../shared/thenRun.js';
import type { Id, RunStats } from '../../shared/types.js';

/** Create the run row with its initial stats (empty stats plus the models). */
export function createRun(
  projectId: Id,
  models: RunStats['models'],
  lookbackHours?: number,
  snapshots?: RunSnapshots,
  ownWalkTopic?: boolean,
  thenRun?: RunThen,
): Id {
  const stats = emptyStats();
  stats.models = models;
  if (lookbackHours !== undefined) stats.lookbackHours = lookbackHours;
  stats.appVersion = appVersion();
  if (thenRun) stats.thenRun = thenRun;
  return storeRun(projectId, stats, snapshots, ownWalkTopic);
}
