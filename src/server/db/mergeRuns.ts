// The run of a merge: it names no collection until it has made one, and never a selection.

import type { Id, RunStats } from '../../shared/types.js';
import { getDb, newId, nowIso } from '../sqlite.js';
import { inTransaction, mustStillExist } from './parts.js';

export function createMergeRun(projectId: Id, stats: RunStats): Id {
  const id = newId('run');
  const ts = nowIso();
  inTransaction(() => {
    for (const source of stats.merge!.sources) mustStillExist('collection', source);
    getDb()
      .prepare(`INSERT INTO runs (id, project_id, status, phase, stats_json, created_at, updated_at, kind) VALUES (?, ?, 'running', 'queued', ?, ?, ?, 'merge')`)
      .run(id, projectId, JSON.stringify(stats), ts, ts);
  });
  return id;
}
