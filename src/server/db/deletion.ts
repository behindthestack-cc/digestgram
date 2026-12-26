// Deleting a collection, a selection or a project, with everything that was made from it.

import { createHash } from 'node:crypto';
import type { DeletableKind, Deletion, DeletionList, UsingJob } from '../../shared/deletion.js';
import type { Id } from '../../shared/types.js';
import { getDb, type Row } from '../sqlite.js';
import { inTransaction } from './parts.js';
import { madeBy, WALK_SELECTION } from './runs.js';
import { refreshesMadeOf } from './refreshLine.js';
import { tookOverFrom } from './takenOver.js';
import { answersOfAndSince } from './changeAnswers.js';
import { madeFromCollection } from './merged.js';
import { forgetChecksOfRuns, namedJob } from './runChecks.js';
import { forgetSelectionCounts } from './selectionPosts.js';
import { forgetSearchTexts } from './postSearch.js';
import { chosenFromComparisons, chosenFromSelections, combinedFromSelections, madeFromResult } from './madeFrom.js';
import { selectionSnapshot } from './selections.js';
import { changesOf, combinationOf, fromFindingsOf, hasNoCriteria, type MadeFromIt } from '../../shared/madeFrom.js';

const forgetters: ((collectionId: Id) => void)[] = [];

/** Has `forget` called for every collection that was deleted: for what is kept in memory of its posts. */
export function whenCollectionGoes(forget: (collectionId: Id) => void): void {
  forgetters.push(forget);
}

const selectionForgetters: ((selectionId: Id) => void)[] = [];

/** The same for every selection that was deleted, by itself or with its collection or project. */
export function whenSelectionGoes(forget: (selectionId: Id) => void): void {
  selectionForgetters.push(forget);
}

const textForgetters: (() => void)[] = [];

/** Has `forget` called whenever posts or comments were deleted: for what is kept in memory of any text. */
export function whenTextsGo(forget: () => void): void {
  textForgetters.push(forget);
}

const forgetTexts = (): void => textForgetters.forEach((forget) => forget());

function forgetSelections(ids: Id[]): void {
  forgetSelectionCounts(ids);
  for (const forget of selectionForgetters) ids.forEach(forget);
}

function forgetCollection(id: Id): void {
  forgetSearchTexts(id);
  forgetTexts();
  for (const forget of forgetters) forget(id);
}

const marks = (ids: unknown[]) => (ids.length === 0 ? 'NULL' : ids.map(() => '?').join(', '));

const TABLES: Record<Exclude<DeletableKind, 'analysis'>, string> = { project: 'projects', collection: 'collections', selection: 'selections', comment_set: 'comment_sets' };
/** Which selections go. */
const SELECTIONS: Record<Exclude<DeletableKind, 'analysis'>, string> = {
  project: 's.collection_id IN (SELECT id FROM collections WHERE project_id = ?)',
  collection: 's.collection_id = ?',
  selection: 's.id = ?',
  comment_set: '0 = ?',
};

const builtOn = (later: MadeFromIt[]) => (later.length > 0 ? { builtOn: later } : {});

/** Whether the selection, or all that stay without it, have no criteria: chosen from findings (#113) or combined (#160). */
function chosenOnes(id: Id, others: Id[]): Pick<DeletionList, 'chosenFromFindings' | 'combinedSelection' | 'comparisonGroup' | 'onlyChosenStay' | 'someCombinedStay'> {
  const own = selectionSnapshot(id);
  if (fromFindingsOf(own)) return { chosenFromFindings: true };
  if (combinationOf(own)) return { combinedSelection: true };
  if (changesOf(own)) return { comparisonGroup: true };
  const rest = others.map(selectionSnapshot);
  if (rest.length === 0 || !rest.every(hasNoCriteria)) return {};
  return { onlyChosenStay: true, ...(rest.some((s) => combinationOf(s) ?? changesOf(s)) ? { someCombinedStay: true } : {}) };
}

/** The later selections that stay and were made from these: chosen from their findings, or combined from them. */
const madeFromSelections = (ids: Id[]): MadeFromIt[] => [...chosenFromSelections(ids), ...combinedFromSelections(ids)];

/** The trials that read a comment set, and so hold quotes of its comments. */
const trialsOfSet = (setId: Id): { id: string; run_id: string }[] =>
  getDb().prepare("SELECT id, run_id FROM trials WHERE json_extract(snapshot, '$.comments.setId') = ?").all(setId) as { id: string; run_id: string }[];

/** The comment set that an analysis read, or null. */
const setOfAnalysis = (id: Id): Id | null =>
  ((getDb().prepare("SELECT json_extract(snapshot, '$.comments.setId') AS set_id FROM analyses WHERE id = ?").get(id) as Row | undefined)?.set_id as Id | null) ?? null;

/** What goes and stays of lines, of findings taken over (#161) and of written answers to what changed (#164): only where there is something. */
function continued(
  kind: 'collection' | 'selection' | 'analysis',
  id: Id,
  analysisIds: Id[],
): Pick<DeletionList, 'refreshes' | 'tookOver' | 'changeAnswers' | 'comparedWith'> {
  const answers = answersOfAndSince(analysisIds);
  const counts = { refreshes: refreshesMadeOf(kind, id).length, tookOver: tookOverFrom(analysisIds), changeAnswers: answers.of, comparedWith: answers.since };
  return Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0));
}

/** A question's analysis with its findings and its runs' records; those written from it stay. */
function goesWithAnalysis(id: Id): DeletionList | null {
  const d = getDb();
  const own = d
    .prepare(
      `SELECT COALESCE(json_extract(a.snapshot, '$.question.recorded'), '') AS question,
         (SELECT count(*) FROM findings f WHERE f.analysis_id = a.id) AS findings,
         (SELECT count(*) FROM analyses w WHERE w.made_from_id = a.id) AS written
       FROM analyses a WHERE a.id = ? AND a.kind = 'question'`,
    )
    .get(id) as { question: string; findings: number; written: number } | undefined;
  if (!own) return null;
  const runs = d.prepare('SELECT id, kind, created_at FROM runs WHERE analysis_id = ? ORDER BY created_at, id').all(id) as Row[];
  const setId = setOfAnalysis(id);
  const trials = setId === null ? 0 : trialsOfSet(setId).length;
  return {
    kind: 'analysis',
    id,
    ...(trials > 0 ? { trials } : {}),
    name: own.question,
    selections: [],
    digests: [],
    analyses: [{ id, question: own.question, findings: Number(own.findings) }],
    writtenFromIt: Number(own.written),
    ...builtOn(madeFromResult('analysis', id)),
    ...continued('analysis', id, [id]),
    otherSelections: 0,
    posts: 0,
    runs: runs.map((r) => ({ id: r.id as string, kind: r.kind as DeletionList['runs'][number]['kind'], createdAt: r.created_at as string })),
  };
}

/** What goes with a project, a collection, a selection or an analysis; null when there is none. */
function goesWith(kind: DeletableKind, id: Id): DeletionList | null {
  if (kind === 'analysis') return goesWithAnalysis(id);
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
      `SELECT c.id, c.created_at, (SELECT count(*) FROM comments m WHERE m.set_id = c.id AND m.context = 0) AS comments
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
  const others =
    kind === 'selection'
      ? (d.prepare('SELECT id FROM selections WHERE id <> ? AND collection_id = (SELECT collection_id FROM selections WHERE id = ?)').all(id, id) as Row[])
      : [];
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
  const trials =
    kind === 'comment_set' ? trialsOfSet(id).length : count(`SELECT count(*) AS n FROM trials WHERE selection_id IN (${marks(ids)})`, ...ids);
  const quotedBy =
    kind === 'comment_set'
      ? (d
          .prepare(
            `SELECT a.id, COALESCE(json_extract(a.snapshot, '$.question.recorded'), '') AS question FROM analyses a
             WHERE a.kind = 'question' AND json_extract(a.snapshot, '$.comments.setId') = ? ORDER BY a.created_at, a.id`,
          )
          .all(id) as { id: string; question: string }[])
      : [];
  const scopeChecks = count(`SELECT count(*) AS n FROM scope_checks WHERE selection_id IN (${marks(ids)})`, ...ids);
  const mergedInto = kind === 'collection' ? madeFromCollection(id) : [];
  return {
    kind,
    id,
    // In a collection or a project the chosen selections go along.
    ...(kind === 'selection' ? { ...builtOn(madeFromSelections(ids)), ...chosenOnes(id, others.map((s) => s.id as string)) } : {}),
    ...(kind === 'collection' ? builtOn([...combinedFromSelections(ids), ...chosenFromComparisons(id, ids)]) : {}),
    // A project takes its lines and its findings with it.
    ...(kind === 'collection' || kind === 'selection' ? continued(kind, id, analyses.map((a) => a.id)) : {}),
    name: (own.name as string | null) ?? null,
    ...(mergedInto.length > 0 ? { mergedInto } : {}),
    ...(kind === 'project' ? { collections: count('SELECT count(*) AS n FROM collections WHERE project_id = ?', id) } : {}),
    selections,
    digests: digests.map((g) => ({ id: g.id, title: g.title })),
    ...(analyses.length > 0 ? { analyses: analyses.map((a) => ({ id: a.id, question: a.question, findings: Number(a.findings) })) } : {}),
    ...(commentSets.length > 0 ? { commentSets: commentSets.map((c) => ({ id: c.id, createdAt: c.created_at, comments: Number(c.comments) })) } : {}),
    ...(trials > 0 ? { trials } : {}),
    ...(scopeChecks > 0 ? { scopeChecks } : {}),
    ...(quotedBy.length > 0 ? { quotedBy: quotedBy.map((a) => ({ id: a.id, question: a.question })) } : {}),
    otherSelections: others.length,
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
    const fetching = getDb()
      .prepare(
        `SELECT r.id, r.kind FROM runs r WHERE r.status = 'running' AND (r.comment_set_id = ?1
           OR r.analysis_id IN (SELECT a.id FROM analyses a WHERE json_extract(a.snapshot, '$.comments.setId') = ?1)
           OR r.id IN (SELECT t.run_id FROM trials t WHERE json_extract(t.snapshot, '$.comments.setId') = ?1))`,
      )
      .get(list.id) as Row | undefined;
    return fetching ? { runId: fetching.id as string, kind: fetching.kind as UsingJob['kind'] } : null;
  }
  if (list.kind === 'analysis') {
    const job = getDb()
      .prepare(
        `SELECT id, kind FROM runs WHERE status = 'running' AND (analysis_id = ?1 OR id IN (SELECT t.run_id FROM trials t
           WHERE json_extract(t.snapshot, '$.comments.setId') = (SELECT json_extract(a.snapshot, '$.comments.setId') FROM analyses a WHERE a.id = ?1)))
         ORDER BY created_at, id LIMIT 1`,
      )
      .get(list.id) as Row | undefined;
    return job ? { runId: job.id as string, kind: job.kind as UsingJob['kind'] } : null;
  }
  // A merge reads its collections for as long as it runs.
  if (list.kind === 'collection') {
    const merging = getDb()
      .prepare(
        `SELECT id, kind FROM runs WHERE status = 'running' AND kind = 'merge'
           AND EXISTS (SELECT 1 FROM json_each(stats_json, '$.merge.sources') WHERE value = ?) ORDER BY created_at, id LIMIT 1`,
      )
      .get(list.id) as Row | undefined;
    if (merging) return { runId: merging.id as string, kind: 'merge' };
  }
  const ids = list.selections.map((s) => s.id);
  // A combination reads its two selections and their collections for as long as it runs (#160).
  const combining = getDb()
    .prepare(
      `SELECT id, kind FROM runs WHERE status = 'running' AND kind = 'combine' AND (
         EXISTS (SELECT 1 FROM json_each(stats_json, '$.combine.sides') WHERE value IN (${marks(ids)}))
         OR EXISTS (SELECT 1 FROM json_each(stats_json, '$.combine.collections') WHERE value = ?))
       ORDER BY created_at, id LIMIT 1`,
    )
    .get(...ids, list.kind === 'collection' ? list.id : '') as Row | undefined;
  if (combining) return { runId: combining.id as string, kind: 'combine' };
  const collection = list.kind === 'collection' ? 'collection_id = ? OR ' : '';
  const row = getDb()
    .prepare(
      `SELECT id, kind FROM runs WHERE status = 'running'
         AND (${collection}selection_id IN (${marks(ids)}) OR from_selection_id IN (${marks(ids)}))
       ORDER BY created_at, id LIMIT 1`,
    )
    .get(...(collection ? [list.id] : []), ...ids, ...ids) as Row | undefined;
  return row ? namedJob({ runId: row.id as string, kind: row.kind as UsingJob['kind'] }) : null;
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
  const forgetTrials = (setId: Id | null) => {
    if (setId !== null) run("DELETE FROM trials WHERE json_extract(snapshot, '$.comments.setId') = ?", setId);
  };
  if (list.kind === 'analysis') {
    forgetChecksOfRuns({ analysisId: list.id });
    forgetTrials(setOfAnalysis(list.id));
    run('UPDATE runs SET analysis_id = NULL WHERE analysis_id = ?', list.id);
    run('DELETE FROM analyses WHERE id = ?', list.id);
    return;
  }
  forgetChecksOfRuns({ selectionIds: ids, digestIds: list.digests.map((g) => g.id) });
  const analyses = `SELECT a.id FROM analyses a WHERE a.selection_id IN (${marks(ids)})`;
  run(`UPDATE runs SET analysis_id = NULL WHERE analysis_id IN (${analyses})`, ...ids);
  run(`UPDATE runs SET selection_id = NULL WHERE selection_id IN (${marks(ids)})`, ...ids);
  const digests = list.digests.map((g) => g.id);
  run(`DELETE FROM digests WHERE id IN (${marks(digests)})`, ...digests);
  if (list.kind === 'comment_set') {
    forgetTrials(list.id);
    run('DELETE FROM comment_sets WHERE id = ?', list.id);
  }
  // The verdicts, analyses and comment sets of a selection, and the posts and channels of a collection, go with their row.
  run(`DELETE FROM selections WHERE id IN (${marks(ids)})`, ...ids);
  if (list.kind === 'collection') {
    run('UPDATE runs SET collection_id = NULL WHERE collection_id = ?', list.id);
    run('DELETE FROM collections WHERE id = ?', list.id);
  }
  // A commenter of whom no comment is left is forgotten; its number isn't given again.
  if (list.commentSets) run('DELETE FROM commenters WHERE NOT EXISTS (SELECT 1 FROM comments m WHERE m.commenter_id = commenters.id)');
}

/** Whether words of comments go with it: a set, or an analysis or trial that quotes one, also one deleted before. */
function holdsComments(kind: DeletableKind, id: Id): boolean {
  if (kind === 'analysis') return setOfAnalysis(id) !== null;
  if (kind === 'comment_set') return true;
  const gone = `(SELECT s.id FROM selections s WHERE ${SELECTIONS[kind].replace('?', '?1')})`;
  const quoting = (table: string) => `SELECT 1 FROM ${table} WHERE selection_id IN ${gone} AND json_extract(snapshot, '$.comments.setId') IS NOT NULL`;
  return getDb().prepare(`SELECT 1 FROM comment_sets WHERE selection_id IN ${gone} UNION ALL ${quoting('analyses')} UNION ALL ${quoting('trials')} LIMIT 1`).get(id) !== undefined;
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
  const hadComments = holdsComments(kind, id);
  const result = inTransaction((): DeleteResult => {
    const now = deletionOf(kind, id);
    if (!now) return { ok: false, reason: 'gone' };
    if (now.inUse) return { ok: false, reason: 'in_use', ...now };
    if (now.token !== token) return { ok: false, reason: 'changed', ...now };
    if (kind === 'project') deleteProject(id);
    else removeListed(now.list);
    return { ok: true, deleted: now.list };
  });
  if (result.ok && hadComments) {
    emptyLog();
    forgetTexts();
  }
  if (result.ok && kind !== 'project') {
    forgetSelections(result.deleted.selections.map((s) => s.id));
    if (kind === 'collection') forgetCollection(id);
  }
  return result;
}

/** Deletes a project with everything in it. Whether a job is running in it is asked before, with `jobGoingIn`. */
export function deleteProject(id: Id): void {
  const idsOf = (sql: string) => (getDb().prepare(sql).all(id) as Row[]).map((r) => r.id as string);
  const hadComments = holdsComments('project', id);
  const { collections, selections } = inTransaction(() => {
    const collections = idsOf('SELECT id FROM collections WHERE project_id = ?');
    const selections = idsOf('SELECT s.id FROM selections s JOIN collections c ON c.id = s.collection_id WHERE c.project_id = ?');
    getDb().prepare('DELETE FROM projects WHERE id = ?').run(id);
    return { collections, selections };
  });
  // Inside a transaction, the caller empties the log after it.
  if (hadComments && !getDb().isTransaction) emptyLog();
  forgetSelections(selections);
  collections.forEach(forgetCollection);
}
