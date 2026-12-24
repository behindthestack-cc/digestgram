/**
 * The one place where tests read the stored channels, edges, posts and verdicts with SQL. The rows come back
 * with the columns they had when they were stored under the run.
 */
import type { DatabaseSync } from 'node:sqlite';

const POSTS =
  'channel_tg_id, msg_id, date, text, views, forwards, is_forward, has_media, links_json, prefilter, prefilter_reason, jev_json, llm_json';

/** Whether this database still has the tables of version 0. */
const isVersion0 = (d: DatabaseSync) => d.prepare("SELECT 1 FROM pragma_table_info('run_posts') WHERE name = 'msg_id'").get() !== undefined;

/** Every post, by its number: of a database before or after the conversion. */
export function storedPosts(d: DatabaseSync): Record<string, unknown>[] {
  return d
    .prepare(
      isVersion0(d)
        ? `SELECT rowid, run_id, ${POSTS} FROM run_posts ORDER BY rowid`
        : `SELECT p.id AS rowid, r.id AS run_id, ${POSTS.replace('prefilter,', "COALESCE(v.prefilter, 'keep') AS prefilter,")}
           FROM collection_posts p
           LEFT JOIN runs r ON r.collection_id = p.collection_id
           LEFT JOIN selection_posts v ON v.selection_id = r.selection_id AND v.post_id = p.id
           LEFT JOIN filter_verdicts f ON f.analysis_id = r.analysis_id AND f.post_id = p.id ORDER BY p.id`,
    )
    .all();
}

/** A run's edges, in the order they were written. */
export function storedEdges(d: DatabaseSync, runId: string): { from: string; to: string }[] {
  return d
    .prepare(
      `SELECT from_tg_id AS "from", to_tg_id AS "to" FROM collection_edges
       WHERE collection_id = (SELECT collection_id FROM runs WHERE id = ?) ORDER BY rowid`,
    )
    .all(runId)
    .map((row) => ({ ...row }) as { from: string; to: string });
}

/** The posts of a run that its selection has a row for, by message number. */
export function storedVerdictPosts(d: DatabaseSync, runId: string): number[] {
  return d
    .prepare(
      `SELECT p.msg_id FROM selection_posts v JOIN collection_posts p ON p.id = v.post_id
       WHERE v.selection_id = (SELECT selection_id FROM runs WHERE id = ?) ORDER BY p.msg_id`,
    )
    .all(runId)
    .map((row) => row.msg_id as number);
}

/** The states of a run's collection and selection, in this order. */
export function storedStates(d: DatabaseSync, runId: string): [string, string] {
  const row = d
    .prepare(
      `SELECT c.status AS collection, s.status AS selection FROM runs r
       JOIN collections c ON c.id = r.collection_id JOIN selections s ON s.id = r.selection_id WHERE r.id = ?`,
    )
    .get(runId)!;
  return [row.collection as string, row.selection as string];
}

/** How many selections a collection has, and how many verdicts they hold. */
export function countSelected(d: DatabaseSync, collectionId: string): { selections: number; verdicts: number } {
  const count = (sql: string) => d.prepare(sql).get(collectionId)!.n as number;
  return {
    selections: count('SELECT count(*) AS n FROM selections WHERE collection_id = ?'),
    verdicts: count('SELECT count(*) AS n FROM selection_posts v JOIN selections s ON s.id = v.selection_id WHERE s.collection_id = ?'),
  };
}

/** How many rows of this kind a collection holds. */
export function countStored(d: DatabaseSync, table: 'channels' | 'edges' | 'posts', collectionId: string): number {
  return d.prepare(`SELECT count(*) AS n FROM collection_${table} WHERE collection_id = ?`).get(collectionId)!.n as number;
}

export interface StoredAnalysis {
  id: string;
  selectionId: string;
  kind: string;
  status: string;
  createdAt: string;
}

/** Every analysis, in the order it was made. */
export function storedAnalyses(d: DatabaseSync): StoredAnalysis[] {
  return d
    .prepare('SELECT id, selection_id AS selectionId, kind, status, created_at AS createdAt FROM analyses ORDER BY rowid')
    .all()
    .map((row) => ({ ...row }) as unknown as StoredAnalysis);
}

/** What each run and digest points at. */
export function storedPointers(d: DatabaseSync): { runs: Record<string, string | null>; digests: Record<string, string | null> } {
  const of = (table: string) =>
    Object.fromEntries(
      d.prepare(`SELECT id, analysis_id FROM ${table} ORDER BY id`).all().map((row) => [row.id as string, row.analysis_id as string | null]),
    );
  return { runs: of('runs'), digests: of('digests') };
}

/** Every digest with the columns it had before analyses, byte for byte comparable. */
export function storedDigests(d: DatabaseSync): Record<string, unknown>[] {
  return d
    .prepare('SELECT * FROM digests ORDER BY id')
    .all()
    .map((row) => {
      const { analysis_id: _analysis, ...rest } = row;
      return rest;
    });
}

/** The filter verdicts that each analysis holds, by message number. */
export function storedFilterVerdicts(d: DatabaseSync): unknown[][] {
  return d
    .prepare(
      `SELECT v.analysis_id, p.msg_id, v.llm_json FROM filter_verdicts v JOIN collection_posts p ON p.id = v.post_id
       ORDER BY v.analysis_id, p.msg_id`,
    )
    .all()
    .map((row) => [row.analysis_id, row.msg_id, row.llm_json]);
}

/** Everything that every table holds, as one text: to look for words that must be gone. */
export function storedText(d: DatabaseSync): string {
  const tables = d.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all().map((t) => t.name as string);
  return JSON.stringify(
    tables.map((name) => {
      // Stored columns only: the guard for old versions has one that cannot be computed.
      const columns = d.prepare('SELECT name FROM pragma_table_info(?)').all(name).map((c) => `"${c.name as string}"`);
      return d.prepare(`SELECT ${columns.join(', ')} FROM "${name}"`).all();
    }),
  );
}
