// The line of a refresh: what a collection, selection or analysis is the refresh of (#161).

import type { RefreshOf } from '../../shared/refresh.js';
import type { Id } from '../../shared/types.js';
import { getDb, json, type Row } from '../sqlite.js';

const TABLES = { collection: 'collections', selection: 'selections', analysis: 'analyses' } as const;
export type Lined = keyof typeof TABLES;

function read(kind: Lined, id: Id): RefreshOf | null {
  const row = getDb().prepare(`SELECT of_json FROM refresh_lines WHERE ${kind}_id = ?`).get(id) as Row | undefined;
  return json<RefreshOf | null>(row?.of_json, null);
}

export const refreshOfCollection = (id: Id): RefreshOf | null => read('collection', id);

/** With whether the original is still there, for a page. */
export function refreshOf(kind: Lined, id: Id): RefreshOf | null {
  const of = read(kind, id);
  return of && { ...of, there: getDb().prepare(`SELECT 1 FROM ${TABLES[kind]} WHERE id = ?`).get(of.id) !== undefined };
}

export function setRefreshOf(kind: Lined, id: Id, of: RefreshOf): void {
  getDb()
    .prepare(
      `INSERT INTO refresh_lines (${kind}_id, of_id, of_json) VALUES (?, ?, ?)
       ON CONFLICT(${kind}_id) DO UPDATE SET of_id = excluded.of_id, of_json = excluded.of_json`,
    )
    .run(id, of.id, JSON.stringify(of));
}

/** What was made as a refresh of this one, oldest first. */
export function refreshesMadeOf(kind: Lined, id: Id): Id[] {
  const rows = getDb()
    .prepare(
      `SELECT t.id FROM refresh_lines l JOIN ${TABLES[kind]} t ON t.id = l.${kind}_id WHERE l.of_id = ? ORDER BY t.created_at, t.rowid`,
    )
    .all(id) as Row[];
  return rows.map((r) => r.id as string);
}
