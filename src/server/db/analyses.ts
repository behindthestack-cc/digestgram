// Analyses of a selection.

import type { Id } from '../../shared/types.js';
import { getDb, newId, nowIso, type Row } from '../sqlite.js';
import { inTransaction } from './parts.js';
import { selectionOfRun } from './runs.js';

/** What an analysis can be. */
export type AnalysisKind = 'digest';
/**
 * `unfinished` while it is made, and for good when its digest was never written; `done` once the
 * digest is stored; `digest_deleted` when the digest was deleted again and only the verdicts are left.
 */
export type AnalysisStatus = 'unfinished' | 'done' | 'digest_deleted';

/** A new, unfinished analysis of a selection. A selection can have any number of them. */
export function createAnalysis(selectionId: Id, kind: AnalysisKind = 'digest'): Id {
  const id = newId('ana');
  getDb()
    .prepare('INSERT INTO analyses (id, selection_id, kind, status, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(id, selectionId, kind, 'unfinished' satisfies AnalysisStatus, nowIso());
  return id;
}

/** A new analysis of the run's selection. It becomes the run's own when the run has none yet. */
export function createRunAnalysis(runId: Id): Id {
  return inTransaction(() => {
    const id = createAnalysis(selectionOfRun(runId));
    getDb().prepare('UPDATE runs SET analysis_id = ? WHERE id = ? AND analysis_id IS NULL').run(id, runId);
    return id;
  });
}

/** The analysis that holds a run's filter verdicts. A run without one has '', which holds nothing. */
export function analysisOfRun(runId: Id): Id {
  const row = getDb().prepare('SELECT analysis_id FROM runs WHERE id = ?').get(runId) as Row | undefined;
  return (row?.analysis_id as string | null | undefined) ?? '';
}
