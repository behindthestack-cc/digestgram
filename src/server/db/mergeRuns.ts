// The run of a merge: it names no collection until it has made one, and never a selection.

import { insertRun } from './newRun.js';
import type { Id, RunStats } from '../../shared/types.js';
import { nowIso } from '../sqlite.js';
import { inTransaction, mustStillExist } from './parts.js';

export function createMergeRun(projectId: Id, stats: RunStats): Id {
  return inTransaction(() => {
    for (const source of stats.merge!.sources) mustStillExist('collection', source);
    return insertRun({ projectId, kind: 'merge', stats }, nowIso());
  });
}
