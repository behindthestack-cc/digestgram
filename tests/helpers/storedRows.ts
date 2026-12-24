/**
 * The one place where tests read the stored channels, edges and posts with SQL. The rows come back
 * with the columns they had when they were stored under the run.
 */
import type { DatabaseSync } from 'node:sqlite';

const CHANNELS = 'tg_id, username, title, about, participants, depth, discovered_via, status, score, reason, stats_json';
const POSTS =
  'channel_tg_id, msg_id, date, text, views, forwards, is_forward, has_media, links_json, prefilter, prefilter_reason, jev_json, llm_json';

export type StoredTable = 'channels' | 'edges' | 'posts';

/** Whether this database still has the tables of version 0. */
const isVersion0 = (d: DatabaseSync) => d.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'run_posts'").get() !== undefined;

/** Every post, by its number: of a database before or after the conversion. */
export function storedPosts(d: DatabaseSync): Record<string, unknown>[] {
  return d
    .prepare(
      isVersion0(d)
        ? `SELECT rowid, run_id, ${POSTS} FROM run_posts ORDER BY rowid`
        : `SELECT p.id AS rowid, r.id AS run_id, ${POSTS} FROM collection_posts p
           LEFT JOIN runs r ON r.collection_id = p.collection_id ORDER BY p.id`,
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

/** How many rows of this kind the database holds for these collections. */
export function countStored(d: DatabaseSync, table: StoredTable, collectionId: string): number {
  const columns = { channels: CHANNELS, edges: 'from_tg_id', posts: POSTS }[table];
  return d.prepare(`SELECT ${columns} FROM collection_${table} WHERE collection_id = ?`).all(collectionId).length;
}
