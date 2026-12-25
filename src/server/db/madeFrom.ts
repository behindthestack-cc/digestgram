// What was made from a result or a selection (#113): selections chosen from findings, and questions
// on only the posts a result cites. Nothing of it is a reference in the database, so that the
// first one can be deleted while the later ones stay; their snapshots say where they came from.

import type { MadeFromIt, ResultKind } from '../../shared/madeFrom.js';
import type { Id } from '../../shared/types.js';
import { getDb, type Row } from '../sqlite.js';

const QUESTION_OF = "COALESCE(json_extract(snapshot, '$.question.recorded'), '')";

/** The later selections and questions that say they were made from this result, the oldest first. */
export function madeFromResult(kind: ResultKind, id: Id): MadeFromIt[] {
  const d = getDb();
  const selections =
    kind === 'analysis'
      ? (d
          .prepare("SELECT id, name FROM selections WHERE json_extract(snapshot, '$.startedFrom.recorded.analysisId') = ? ORDER BY created_at, rowid")
          .all(id) as Row[])
      : [];
  const questions = d
    .prepare(
      `SELECT id, ${QUESTION_OF} AS name FROM analyses
       WHERE kind = 'question' AND json_extract(snapshot, '$.only.madeFrom.id') = ? AND json_extract(snapshot, '$.only.madeFrom.kind') = ?
       ORDER BY created_at, rowid`,
    )
    .all(id, kind) as Row[];
  return [
    ...selections.map((s): MadeFromIt => ({ kind: 'selection', id: s.id as string, name: (s.name as string | null) ?? 'Selection' })),
    ...questions.map((q): MadeFromIt => ({ kind: 'analysis', id: q.id as string, name: q.name as string })),
  ];
}

/** The selections that were chosen from findings of these selections and aren't among them. */
export function chosenFromSelections(selectionIds: Id[]): MadeFromIt[] {
  const list = JSON.stringify(selectionIds);
  return (
    getDb()
      .prepare(
        `SELECT id, name FROM selections
         WHERE json_extract(snapshot, '$.startedFrom.recorded.selectionId') IN (SELECT value FROM json_each(?))
           AND id NOT IN (SELECT value FROM json_each(?)) ORDER BY created_at, rowid`,
      )
      .all(list, list) as Row[]
  ).map((s) => ({ kind: 'selection', id: s.id as string, name: (s.name as string | null) ?? 'Selection' }));
}

/** Whether the result still exists, to say so where its name is shown. */
export function resultExists(kind: ResultKind, id: Id): boolean {
  return getDb().prepare(`SELECT 1 FROM ${kind === 'analysis' ? 'analyses' : 'digests'} WHERE id = ?`).get(id) !== undefined;
}

/** The combined selections (#160) that have one of these as a side and aren't among them. */
export function combinedFromSelections(selectionIds: Id[]): MadeFromIt[] {
  const list = JSON.stringify(selectionIds);
  const side = (n: number) => `json_extract(snapshot, '$.startedFrom.recorded.sides[${n}].id') IN (SELECT value FROM json_each(?1))`;
  return (
    getDb()
      .prepare(`SELECT id, name FROM selections WHERE (${side(0)} OR ${side(1)}) AND id NOT IN (SELECT value FROM json_each(?1)) ORDER BY created_at, rowid`)
      .all(list) as Row[]
  ).map((s) => ({ kind: 'selection', id: s.id as string, name: (s.name as string | null) ?? 'Selection' }));
}

/** The selections made of a comparison (#163) with one of the collections on a side, without those named. */
export function chosenFromComparisons(collectionId: Id, without: Id[]): MadeFromIt[] {
  const side = (name: 'earlier' | 'later') => `json_extract(snapshot, '$.startedFrom.recorded.${name}.id') = ?1`;
  return (
    getDb()
      .prepare(
        `SELECT id, name FROM selections WHERE json_extract(snapshot, '$.startedFrom.recorded.kind') = 'changes'
           AND (${side('earlier')} OR ${side('later')}) AND id NOT IN (SELECT value FROM json_each(?2)) ORDER BY created_at, rowid`,
      )
      .all(collectionId, JSON.stringify(without)) as Row[]
  ).map((s) => ({ kind: 'selection', id: s.id as string, name: (s.name as string | null) ?? 'Selection' }));
}
