// The one way to store a new run.

import type { Id, RunStats, RunSummary } from '../../shared/types.js';
import { getDb, newId } from '../sqlite.js';

export interface NewRun {
  projectId: Id;
  kind: RunSummary['kind'];
  stats: RunStats;
  /** What it reads or makes, as far as it is known now. */
  collectionId?: Id;
  selectionId?: Id;
  analysisId?: Id;
  commentSetId?: Id;
  /** Null for the first selection of a merged collection that starts from no selection (#159). */
  fromSelectionId?: Id | null;
}

/**
 * Stores a run that is about to begin and returns its id. Call it inside the transaction that checks
 * whether it may begin and makes what belongs to it, with the time that those things bear too.
 */
export function insertRun(run: NewRun, at: string): Id {
  const id = newId('run');
  getDb()
    .prepare(
      `INSERT INTO runs (id, project_id, kind, status, phase, stats_json, created_at, updated_at, collection_id, selection_id, analysis_id, comment_set_id, from_selection_id)
       VALUES (?, ?, ?, 'running', 'queued', ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id, run.projectId, run.kind, JSON.stringify(run.stats), at, at,
      run.collectionId ?? null, run.selectionId ?? null, run.analysisId ?? null, run.commentSetId ?? null, run.fromSelectionId ?? null,
    );
  return id;
}
