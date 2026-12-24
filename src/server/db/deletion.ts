// Deleting a collection, a selection or a project, with everything that was made from it.

import { createHash } from 'node:crypto';
import type { DeletableKind, Deletion, DeletionList, UsingJob } from '../../shared/deletion.js';
import type { Id } from '../../shared/types.js';
import { getDb, type Row } from '../sqlite.js';
import { inTransaction } from './parts.js';
import { madeBy, WALK_SELECTION } from './runs.js';
import { forgetSelectionCounts } from './postPages.js';
import { forgetSearchTexts } from './postSearch.js';

const forgetters: ((collectionId: Id) => void)[] = [];

/** Has `forget` called for every collection that was deleted: for what is kept in memory of its posts. */
export function whenCollectionGoes(forget: (collectionId: Id) => void): void {
  forgetters.push(forget);
}

function forgetCollection(id: Id): void {
  forgetSearchTexts(id);
  for (const forget of forgetters) forget(id);
}

const marks = (ids: unknown[]) => (ids.length === 0 ? 'NULL' : ids.map(() => '?').join(', '));

const TABLES: Record<DeletableKind, string> = { project: 'projects', collection: 'collections', selection: 'selections', comment_set: 'comment_sets' };
/** Which selections go. */
const SELECTIONS: Record<DeletableKind, string> = {
  project: 's.collection_id IN (SELECT id FROM collections WHERE project_id = ?)',
  collection: 's.collection_id = ?',
  selection: 's.id = ?',
  comment_set: '0 = ?',
};

/** What goes with a project, a collection or a selection; null when there is none. */
function goesWith(kind: DeletableKind, id: Id): DeletionList | null {
  const d = getDb();
  // A comment set has no name.
  const own = d.prepare(`SELECT ${kind === 'comment_set' ? 'NULL AS name' : 'name'} FROM ${TABLES[kind]} WHERE id = ?`).get(id) as Row | undefined;
  if (!own) return null;
  const count = (sql: string, ...params: string[]) => Number((d.prepare(sql).get(...params) as Row).n);
  const selections = (
    d
      .prepare(
        `SELECT s.id, s.name, s.created_at,
           (SELECT r.id FROM runs r WHERE ${madeBy('s.id')}) AS run_id
         FROM selections s WHERE ${SELECTIONS[kind]} ORDER BY s.created_at, s.id`,
      )
      .all(id) as Row[]
  ).map((s) => ({ id: s.id as string, name: (s.name as string | null) ?? null, runId: (s.run_id as string | null) ?? null, createdAt: s.created_at as string }));
  const ids = selections.map((s) => s.id);
  // A project's digests go all, also those that are of no selection of it.
  const digests = d
    .prepare(
      kind === 'project'
        ? 'SELECT g.id, g.title FROM digests g WHERE g.project_id = ? ORDER BY g.created_at, g.id'
        : `SELECT g.id, g.title FROM digests g JOIN analyses a ON a.id = g.analysis_id
           WHERE a.selection_id IN (${marks(ids)}) ORDER BY g.created_at, g.id`,
    )
    .all(...(kind === 'project' ? [id] : ids)) as { id: string; title: string }[];
  const commentSets = d
    .prepare(
      `SELECT c.id, c.created_at, (SELECT count(*) FROM comments m WHERE m.set_id = c.id) AS comments
       FROM comment_sets c WHERE ${kind === 'comment_set' ? 'c.id = ?' : `c.selection_id IN (${marks(ids)})`} ORDER BY c.created_at, c.id`,
    )
    .all(...(kind === 'comment_set' ? [id] : ids)) as { id: string; created_at: string; comments: number }[];
  const ofRun =
    kind === 'comment_set'
      ? { where: 'r.comment_set_id = ?', params: [id] }
      : kind === 'project'
      ? { where: 'r.project_id = ?', params: [id] }
      : {
          where: `${kind === 'collection' ? 'r.collection_id = ? OR ' : ''}r.selection_id IN (${marks(ids)})
            OR r.analysis_id IN (SELECT a.id FROM analyses a WHERE a.selection_id IN (${marks(ids)}))
            OR ${WALK_SELECTION} IN (${marks(ids)})`,
          params: [...(kind === 'collection' ? [id] : []), ...ids, ...ids, ...ids],
        };
  const runs = d
    .prepare(`SELECT r.id, r.kind, r.created_at FROM runs r WHERE ${ofRun.where} ORDER BY r.created_at, r.id`)
    .all(...ofRun.params) as { id: string; kind: DeletionList['runs'][number]['kind']; created_at: string }[];
  const otherSelections =
    kind === 'selection'
      ? count('SELECT count(*) AS n FROM selections WHERE id <> ? AND collection_id = (SELECT collection_id FROM selections WHERE id = ?)', id, id)
      : 0;
  const posts =
    kind === 'collection'
      ? count('SELECT count(*) AS n FROM collection_posts WHERE collection_id = ?', id)
      : kind === 'project'
        ? count('SELECT count(*) AS n FROM collection_posts WHERE collection_id IN (SELECT id FROM collections WHERE project_id = ?)', id)
        : 0;
  // A question's text is in its snapshot.
  const analyses = d
    .prepare(
      `SELECT a.id, COALESCE(json_extract(a.snapshot, '$.question.recorded'), '') AS question,
         (SELECT count(*) FROM findings f WHERE f.analysis_id = a.id) AS findings
       FROM analyses a WHERE a.kind = 'question' AND a.selection_id IN (${marks(ids)}) ORDER BY a.created_at, a.id`,
    )
    .all(...ids) as { id: string; question: string; findings: number }[];
  return {
    kind,
    id,
    name: (own.name as string | null) ?? null,
    ...(kind === 'project' ? { collections: count('SELECT count(*) AS n FROM collections WHERE project_id = ?', id) } : {}),
    selections,
    digests: digests.map((g) => ({ id: g.id, title: g.title })),
    ...(analyses.length > 0 ? { analyses: analyses.map((a) => ({ id: a.id, question: a.question, findings: Number(a.findings) })) } : {}),
    ...(commentSets.length > 0 ? { commentSets: commentSets.map((c) => ({ id: c.id, createdAt: c.created_at, comments: Number(c.comments) })) } : {}),
    otherSelections,
    posts,
    runs: runs.map((r) => ({ id: r.id, kind: r.kind, createdAt: r.created_at })),
  };
}

/**
 * The running job that uses it: one that writes into the collection or one of its selections, reads
 * one of them, or makes a selection from one. A project goes by the jobs this server is doing
 * (`jobGoingIn`), so that a run that is only stored as running doesn't keep it.
 */
function jobUsing(list: DeletionList): UsingJob | null {
  if (list.kind === 'project') return null;
  if (list.kind === 'comment_set') {
    const fetching = getDb().prepare("SELECT id, kind FROM runs WHERE status = 'running' AND comment_set_id = ?").get(list.id) as Row | undefined;
    return fetching ? { runId: fetching.id as string, kind: fetching.kind as UsingJob['kind'] } : null;
  }
  const ids = list.selections.map((s) => s.id);
  const collection = list.kind === 'collection' ? 'collection_id = ? OR ' : '';
  const row = getDb()
    .prepare(
      `SELECT id, kind FROM runs WHERE status = 'running'
         AND (${collection}selection_id IN (${marks(ids)}) OR from_selection_id IN (${marks(ids)}))
       ORDER BY created_at, id LIMIT 1`,
    )
    .get(...(collection ? [list.id] : []), ...ids, ...ids) as Row | undefined;
  return row ? { runId: row.id as string, kind: row.kind as UsingJob['kind'] } : null;
}

const tokenOf = (list: DeletionList) => createHash('sha256').update(JSON.stringify(list)).digest('hex');

export function deletionOf(kind: DeletableKind, id: Id): Deletion | null {
  return inTransaction(() => {
    const list = goesWith(kind, id);
    return list && { list, token: tokenOf(list), inUse: jobUsing(list) };
  });
}

/** Removes what the list names. Runs stay, without their pointers to what is gone. */
function removeListed(list: DeletionList): void {
  const d = getDb();
  const ids = list.selections.map((s) => s.id);
  const run = (sql: string, ...params: string[]) => d.prepare(sql).run(...params);
  const analyses = `SELECT a.id FROM analyses a WHERE a.selection_id IN (${marks(ids)})`;
  run(`UPDATE runs SET analysis_id = NULL WHERE analysis_id IN (${analyses})`, ...ids);
  run(`UPDATE runs SET selection_id = NULL WHERE selection_id IN (${marks(ids)})`, ...ids);
  const digests = list.digests.map((g) => g.id);
  run(`DELETE FROM digests WHERE id IN (${marks(digests)})`, ...digests);
  if (list.kind === 'comment_set') run('DELETE FROM comment_sets WHERE id = ?', list.id);
  // The verdicts, analyses and comment sets of a selection, and the posts and channels of a collection, go with their row.
  run(`DELETE FROM selections WHERE id IN (${marks(ids)})`, ...ids);
  if (list.kind === 'collection') {
    run('UPDATE runs SET collection_id = NULL WHERE collection_id = ?', list.id);
    run('DELETE FROM collections WHERE id = ?', list.id);
  }
  // A commenter of whom no comment is left is forgotten; its number isn't given again.
  if (list.commentSets) run('DELETE FROM commenters WHERE NOT EXISTS (SELECT 1 FROM comments m WHERE m.commenter_id = commenters.id)');
}

/** Moves the write-ahead log into the file and empties it, so deleted comment texts don't stay in it. */
function emptyLog(): void {
  getDb().exec('PRAGMA wal_checkpoint(TRUNCATE)');
}

export type DeleteResult =
  | { ok: true; deleted: DeletionList }
  | { ok: false; reason: 'gone' }
  | ({ ok: false; reason: 'in_use' | 'changed' } & Deletion);

/**
 * Deletes it if what goes with it is still what `token` names and no job uses it; for a project the
 * caller asks `jobGoingIn` first. Everything is looked up again and removed in one transaction, or
 * nothing is.
 */
export function deletePart(kind: DeletableKind, id: Id, token: string): DeleteResult {
  const result = inTransaction((): DeleteResult => {
    const now = deletionOf(kind, id);
    if (!now) return { ok: false, reason: 'gone' };
    if (now.inUse) return { ok: false, reason: 'in_use', ...now };
    if (now.token !== token) return { ok: false, reason: 'changed', ...now };
    if (kind === 'project') deleteProject(id);
    else removeListed(now.list);
    return { ok: true, deleted: now.list };
  });
  // A project's deletion has forgotten what it held itself.
  if (result.ok && result.deleted.commentSets) emptyLog();
  if (result.ok && kind !== 'project') {
    forgetSelectionCounts(result.deleted.selections.map((s) => s.id));
    if (kind === 'collection') forgetCollection(id);
  }
  return result;
}

/** Deletes a project with everything in it. Whether a job is running in it is asked before, with `jobGoingIn`. */
export function deleteProject(id: Id): void {
  const idsOf = (sql: string) => (getDb().prepare(sql).all(id) as Row[]).map((r) => r.id as string);
  const hadComments = () =>
    getDb()
      .prepare(
        `SELECT 1 FROM comment_sets cs JOIN selections s ON s.id = cs.selection_id
         JOIN collections c ON c.id = s.collection_id WHERE c.project_id = ? LIMIT 1`,
      )
      .get(id) !== undefined;
  const comments = hadComments();
  const { collections, selections } = inTransaction(() => {
    const collections = idsOf('SELECT id FROM collections WHERE project_id = ?');
    const selections = idsOf('SELECT s.id FROM selections s JOIN collections c ON c.id = s.collection_id WHERE c.project_id = ?');
    getDb().prepare('DELETE FROM projects WHERE id = ?').run(id);
    return { collections, selections };
  });
  // Inside a transaction, the caller empties the log after it.
  if (comments && !getDb().isTransaction) emptyLog();
  forgetSelectionCounts(selections);
  collections.forEach(forgetCollection);
}
