// Analyses of a selection.

import type { MadeFrom } from '../../shared/analyses.js';
import type { PartState } from '../../shared/collections.js';
import type { Id, LlmVerdict } from '../../shared/types.js';
import { parseAnalysisSnapshot, type AnalysisSnapshot } from '../snapshot.js';
import { getDb, newId, nowIso, type Row } from '../sqlite.js';
import { inTransaction } from './parts.js';
import { madeFromResult } from './madeFrom.js';
import { madeBy, selectionOfRun } from './runs.js';

/** What an analysis can be. */
export type AnalysisKind = 'digest' | 'question';
/**
 * `unfinished` while it is made, and for good when its digest was never written; `done` once the
 * digest is stored; `digest_deleted` when the digest was deleted again and only the verdicts are left.
 */
export type AnalysisStatus = 'unfinished' | 'done' | 'digest_deleted';

/** A new, unfinished analysis of a selection. A selection can have any number of them. */
export function createAnalysis(selectionId: Id, kind: AnalysisKind = 'digest', snapshot?: AnalysisSnapshot): Id {
  const id = newId('ana');
  getDb()
    .prepare('INSERT INTO analyses (id, selection_id, kind, status, created_at, snapshot) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, selectionId, kind, 'unfinished' satisfies AnalysisStatus, nowIso(), snapshot ? JSON.stringify(snapshot) : null);
  return id;
}

/** A new analysis of the run's selection. It becomes the run's own when the run has none yet. */
export function createRunAnalysis(runId: Id, snapshot?: AnalysisSnapshot): Id {
  return inTransaction(() => {
    const id = createAnalysis(selectionOfRun(runId), 'digest', snapshot);
    getDb().prepare('UPDATE runs SET analysis_id = ? WHERE id = ? AND analysis_id IS NULL').run(id, runId);
    return id;
  });
}

/** The analysis that holds a run's filter verdicts. A run without one has '', which holds nothing. */
export function analysisOfRun(runId: Id): Id {
  const row = getDb().prepare('SELECT analysis_id FROM runs WHERE id = ?').get(runId) as Row | undefined;
  return (row?.analysis_id as string | null | undefined) ?? '';
}

/** What shaped an analysis; null when nothing was kept. */
export function analysisSnapshot(analysisId: Id): AnalysisSnapshot | null {
  const row = getDb().prepare('SELECT snapshot FROM analyses WHERE id = ?').get(analysisId) as Row | undefined;
  return typeof row?.snapshot === 'string' ? parseAnalysisSnapshot(row.snapshot) : null;
}

/** The selection a digest was made from, with what shaped the digest; null when its analysis says nothing. */
export function madeFromOfDigest(digestId: Id): MadeFrom | null {
  const row = getDb()
    .prepare(
      `SELECT a.id AS analysis_id, s.id, s.name, s.status, s.created_at, s.collection_id,
         (SELECT r.id FROM runs r WHERE ${madeBy('s.id')}) AS run_id
       FROM digests d
       JOIN analyses a ON a.id = d.analysis_id
       JOIN selections s ON s.id = a.selection_id
       JOIN collections c ON c.id = s.collection_id
       WHERE d.id = ? AND c.project_id = d.project_id`,
    )
    .get(digestId) as Row | undefined;
  if (!row) return null;
  const madeFromIt = madeFromResult('digest', digestId);
  return {
    selection: {
      id: row.id as string,
      name: (row.name as string | null) ?? null,
      runId: (row.run_id as string | null) ?? null,
      status: (row.status as PartState | null) ?? 'incomplete',
      createdAt: row.created_at as string,
      collectionId: row.collection_id as string,
    },
    snapshot: analysisSnapshot(row.analysis_id as string),
    ...(madeFromIt.length > 0 ? { madeFromIt } : {}),
  };
}

/** What the readers said of each post in an analysis, by the post's id. A post they said nothing of isn't in it. */
export function readerVerdicts(analysisId: Id): Map<number, LlmVerdict> {
  const rows = getDb().prepare('SELECT post_id, llm_json FROM filter_verdicts WHERE analysis_id = ? AND llm_json IS NOT NULL').all(analysisId) as Row[];
  return new Map(rows.map((r) => [Number(r.post_id), JSON.parse(r.llm_json as string) as LlmVerdict]));
}
