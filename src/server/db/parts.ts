// The states of a collection and a selection, and the transaction around what writes them.

import type { Id } from '../../shared/types.js';
import { getDb, type Row } from '../sqlite.js';
import { commitOrRollBack, withSoleUse } from '../upgrade.js';

/**
 * What a collection or a selection can be. `being_made` while it is written; `finished` once
 * everything it was made for is in it; `incomplete` when the making ended before that. Only one
 * that is being made can be written to, and nothing turns it back into one.
 */
export const PART_STATUSES = ['being_made', 'finished', 'incomplete'] as const;
export type PartStatus = (typeof PART_STATUSES)[number];

const TABLE_OF_PART = { collection: 'collections', selection: 'selections' } as const;
type Part = keyof typeof TABLE_OF_PART;

function partStatus(part: Part, id: Id): PartStatus | null {
  const row = getDb().prepare(`SELECT status FROM ${TABLE_OF_PART[part]} WHERE id = ?`).get(id) as Row | undefined;
  return (row?.status as PartStatus | undefined) ?? null;
}

/** Said when a job would start from something that was deleted a moment ago. */
export class DeletedMeanwhile extends Error {
  readonly statusCode = 409;
}

/** Throws when the collection or selection was deleted. Called where a job starts, in the same transaction. */
export function mustStillExist(part: Part, id: Id): void {
  if (partStatus(part, id) === null) throw new DeletedMeanwhile(`The ${part} this job would use was deleted. Nothing was started.`);
}

/** The state of a collection; null when there is none. */
export function collectionStatus(collectionId: Id): PartStatus | null {
  return partStatus('collection', collectionId);
}

/** The state of a selection; null when there is none. */
export function selectionStatus(selectionId: Id): PartStatus | null {
  return partStatus('selection', selectionId);
}

/**
 * Every function that writes into a collection or a selection asks here first, which reads the
 * stored state: a finished or incomplete one can't change, whoever asks.
 */
export function mustBeBeingMade(part: Part, id: Id): void {
  const status = partStatus(part, id);
  if (status === 'being_made') return;
  if (status === null) throw new Error(`There is no ${part} ${id}.`);
  throw new Error(`The ${part} ${id} is ${status} and can't change.`);
}

export function close(part: Part, id: Id, status: Exclude<PartStatus, 'being_made'>): void {
  getDb().prepare(`UPDATE ${TABLE_OF_PART[part]} SET status = ? WHERE id = ? AND status = 'being_made'`).run(status, id);
}

/** Whether every post of the selection's collection has a prefilter verdict, and Jev's answer if the prefilter kept it. */
/**
 * Whether the filtering didn't run to its end, for a selection that is incomplete: a post was never
 * asked about, none is without an answer (so something else stopped it), or the walk that read its
 * collection broke off. A failed request leaves a note on its posts, so it is none of these.
 */
export function brokeOff(selectionId: Id, walkRun: boolean): boolean {
  const d = getDb();
  const has = (condition: string) =>
    d
      .prepare(
        `SELECT 1 FROM selections s
         JOIN collection_posts p ON p.collection_id = s.collection_id
         LEFT JOIN selection_posts v ON v.selection_id = s.id AND v.post_id = p.id
         WHERE s.id = ? AND (${condition}) LIMIT 1`,
      )
      .get(selectionId) !== undefined;
  if (has("v.post_id IS NULL OR v.prefilter = 'keep' AND v.jev_json IS NULL")) return true;
  if (!has("v.prefilter = 'keep' AND json_extract(v.jev_json, '$.reason') IS 'jev_error'")) return true;
  const walk = d
    .prepare('SELECT c.status FROM selections s JOIN collections c ON c.id = s.collection_id WHERE s.id = ?')
    .get(selectionId) as { status: string | null } | undefined;
  return walkRun && walk?.status !== 'finished';
}

export function allJudged(selectionId: Id): boolean {
  return (
    getDb()
      .prepare(
        `SELECT 1 FROM selections s
         JOIN collection_posts p ON p.collection_id = s.collection_id
         LEFT JOIN selection_posts v ON v.selection_id = s.id AND v.post_id = p.id
         WHERE s.id = ? AND (v.post_id IS NULL OR v.prefilter = 'keep'
           AND (v.jev_json IS NULL OR json_extract(v.jev_json, '$.reason') IS 'jev_error'))`,
      )
      .get(selectionId) === undefined
  );
}

/**
 * All of `work` or nothing of it; inside another transaction it is part of that one. IMMEDIATE,
 * because SQLite waits for another program's write only here: one that comes between the first read
 * and the first write of `work` would make it fail at once.
 */
export function inTransaction<T>(work: () => T): T {
  if (getDb().isTransaction) return work();
  getDb().exec('BEGIN IMMEDIATE');
  return commitOrRollBack(getDb(), work);
}

/**
 * Run `work` if no other program has the database open, and say whether it ran. Nobody else can
 * read or write meanwhile.
 */
export function withDatabaseToItself(work: () => void): boolean {
  return withSoleUse(getDb(), work);
}
