// The link from a question or a digest to the check of its pair (#148), by the run that asked it. It
// stands beside the snapshot, never in it (ADR 0003), and keeps what the method note needs of the
// check once that has ended.

import { getDb, type Row } from '../sqlite.js';
import type { Id } from '../../shared/types.js';

export interface RunCheck {
  runId: Id;
  /** The check of the pair; null where none was made. */
  checkId: Id | null;
  /** Why none was made. */
  why: string | null;
  note: string | null;
}

const record = (r: Row): RunCheck => ({
  runId: r.run_id as string,
  checkId: (r.check_id as string | null) ?? null,
  why: (r.why as string | null) ?? null,
  note: (r.note_json as string | null) ?? null,
});

export function insertRunCheck(runId: Id, check: { checkId?: Id; why?: string }): void {
  getDb()
    .prepare('INSERT OR IGNORE INTO run_checks (run_id, check_id, why) VALUES (?, ?, ?)')
    .run(runId, check.checkId ?? null, check.why ?? null);
}

export function setRunCheck(runId: Id, check: { checkId?: Id; why?: string }): void {
  getDb().prepare('UPDATE run_checks SET check_id = ?, why = ? WHERE run_id = ?').run(check.checkId ?? null, check.why ?? null, runId);
}

/** Keeps what the note needs with every question and digest that uses this check. */
export function keepNote(checkId: Id, note: unknown): void {
  getDb().prepare('UPDATE run_checks SET note_json = ? WHERE check_id = ?').run(JSON.stringify(note), checkId);
}

const first = (join: string, where: string, id: Id): RunCheck | null => {
  const row = getDb().prepare(`SELECT c.* FROM run_checks c ${join} WHERE ${where} ORDER BY c.run_id LIMIT 1`).get(id) as Row | undefined;
  return row ? record(row) : null;
};

export const runCheckOfAnalysis = (analysisId: Id): RunCheck | null => first('JOIN runs r ON r.id = c.run_id', 'r.analysis_id = ?', analysisId);
export const runCheckOfDigest = (digestId: Id): RunCheck | null => first('JOIN digests d ON d.run_id = c.run_id', 'd.id = ?', digestId);

/** The check a run of kind `scope_check` made. */
export function checkOfRun(runId: Id): Id | null {
  const row = getDb().prepare('SELECT id FROM scope_checks WHERE run_id = ?').get(runId) as Row | undefined;
  return (row?.id as string | undefined) ?? null;
}
