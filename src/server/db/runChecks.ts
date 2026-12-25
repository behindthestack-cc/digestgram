// The link from a question or a digest to the check of its pair (#148), by the run that asked it. It
// stands beside the snapshot, never in it (ADR 0003), and keeps what the method note needs of the
// check once that has ended.

import { getDb, type Row } from '../sqlite.js';
import type { UsingJob } from '../../shared/deletion.js';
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

/** A run that is to have a check, before it is known which or why none. */
export function insertRunCheck(runId: Id): void {
  getDb().prepare('INSERT OR IGNORE INTO checks_of_runs (run_id) VALUES (?)').run(runId);
}

/** Whether a run still wants its check: what it made can be deleted before the check starts. */
export const wantsCheck = (runId: Id): boolean => getDb().prepare('SELECT 1 FROM checks_of_runs WHERE run_id = ?').get(runId) !== undefined;

/** Nothing where the row is gone. */
export function setRunCheck(runId: Id, check: { checkId?: Id; why?: string }): void {
  getDb().prepare('UPDATE checks_of_runs SET check_id = ?, why = ?, note_json = NULL WHERE run_id = ?').run(check.checkId ?? null, check.why ?? null, runId);
}

const OPEN = 'check_id IS NULL AND why IS NULL';
/** Whether a run waits for a check that hasn't started. */
export const checksToStart = (): boolean => getDb().prepare(`SELECT 1 FROM checks_of_runs WHERE ${OPEN} LIMIT 1`).get() !== undefined;
/** After a restart nothing starts them any more. */
export function closeChecksToStart(why: string): void {
  getDb().prepare(`UPDATE checks_of_runs SET why = ? WHERE ${OPEN}`).run(why);
}

/** Keeps what the note needs with every question and digest that uses this check. */
export function keepNote(checkId: Id, note: unknown): void {
  getDb().prepare('UPDATE checks_of_runs SET note_json = ? WHERE check_id = ?').run(JSON.stringify(note), checkId);
}

const first = (join: string, where: string, id: Id): RunCheck | null => {
  const row = getDb().prepare(`SELECT c.* FROM checks_of_runs c ${join} WHERE ${where} ORDER BY c.run_id LIMIT 1`).get(id) as Row | undefined;
  return row ? record(row) : null;
};

export const runCheckOfAnalysis = (analysisId: Id): RunCheck | null => first('JOIN runs r ON r.id = c.run_id', 'r.analysis_id = ?', analysisId);
export const runCheckOfDigest = (digestId: Id): RunCheck | null => first('JOIN digests d ON d.run_id = c.run_id', 'd.id = ?', digestId);

/**
 * Forgets what was kept of the checks of an analysis, or of selections and their digests, which are
 * being deleted: it holds the question's words. The runs stay.
 */
export function forgetChecksOfRuns(of: { analysisId: Id } | { selectionIds: Id[]; digestIds: Id[] }): void {
  const d = getDb();
  if ('analysisId' in of) {
    d.prepare('DELETE FROM checks_of_runs WHERE run_id IN (SELECT id FROM runs WHERE analysis_id = ?)').run(of.analysisId);
    return;
  }
  const marks = (ids: Id[]) => ids.map(() => '?').join(', ');
  d.prepare(
    `DELETE FROM checks_of_runs WHERE run_id IN (SELECT id FROM runs WHERE selection_id IN (${marks(of.selectionIds)})
       UNION SELECT run_id FROM digests WHERE id IN (${marks(of.digestIds)}) AND run_id IS NOT NULL)`,
  ).run(...of.selectionIds, ...of.digestIds);
}

/** The runs that wrote the digests of a selection. */
export const digestRuns = (selectionId: Id): Id[] =>
  (getDb().prepare('SELECT d.run_id FROM digests d JOIN runs r ON r.id = d.run_id WHERE r.selection_id = ?').all(selectionId) as Row[]).map((r) => r.run_id as Id);

/** The selection a digest was written from. */
export function selectionOfDigest(digestId: Id): Id | null {
  const row = getDb().prepare('SELECT r.selection_id FROM digests d JOIN runs r ON r.id = d.run_id WHERE d.id = ?').get(digestId) as Row | undefined;
  return (row?.selection_id as Id | null) ?? null;
}

/** The check a run of kind `scope_check` made. */
export function checkOfRun(runId: Id): Id | null {
  const row = getDb().prepare('SELECT id FROM scope_checks WHERE run_id = ?').get(runId) as Row | undefined;
  return (row?.id as string | undefined) ?? null;
}

/** A running job as a refusal names it: a check says when it started by itself. */
export function namedJob(job: UsingJob): UsingJob {
  const own = job.kind === 'scope_check' && getDb().prepare('SELECT 1 FROM scope_checks WHERE run_id = ? AND auto = 1').get(job.runId);
  return own ? { ...job, byItself: true } : job;
}

/** Whether the digest was written with the user's own instructions, as its snapshot says. */
export const writtenToOwnInstructions = (digestId: Id): boolean =>
  Boolean(
    getDb()
      .prepare("SELECT 1 FROM digests d JOIN analyses a ON a.id = d.analysis_id WHERE d.id = ? AND json_extract(a.snapshot, '$.ownInstructions.recorded') = 1")
      .get(digestId),
  );

/** With a digest that is deleted: what was kept of its check. */
export function forgetCheckOfDigest(digestId: Id): void {
  getDb().prepare('DELETE FROM checks_of_runs WHERE run_id = (SELECT run_id FROM digests WHERE id = ?)').run(digestId);
}
