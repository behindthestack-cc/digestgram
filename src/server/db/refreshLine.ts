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

const isThere = (kind: Lined, id: Id): boolean => getDb().prepare(`SELECT 1 FROM ${TABLES[kind]} WHERE id = ?`).get(id) !== undefined;

/** The nearest one before it in its line that is still there. */
export function nearestBefore(kind: Lined, id: Id): Id | null {
  const of = read(kind, id);
  return (of && [of.id, ...(of.before ?? [])].find((before) => isThere(kind, before))) ?? null;
}

/** With whether the original is still there, for a page. */
export function refreshOf(kind: Lined, id: Id): RefreshOf | null {
  const of = read(kind, id);
  if (!of) return null;
  const there = isThere(kind, of.id);
  const nearest = there ? null : nearestBefore(kind, id);
  return { ...of, there, ...(nearest ? { nearest } : {}) };
}

/** What a refresh of this one has before it in its line, beside this one itself. */
export function lineBefore(kind: Lined, id: Id): { before?: Id[] } {
  const of = read(kind, id);
  return of ? { before: [of.id, ...(of.before ?? [])] } : {};
}

export function setRefreshOf(kind: Lined, id: Id, of: RefreshOf): void {
  getDb()
    .prepare(
      `INSERT INTO refresh_lines (${kind}_id, of_id, of_json) VALUES (?, ?, ?)
       ON CONFLICT(${kind}_id) DO UPDATE SET of_id = excluded.of_id, of_json = excluded.of_json`,
    )
    .run(id, of.id, JSON.stringify(of));
}

/** What was made as a refresh of this one, or of a deleted one between the two, oldest first. */
export function refreshesMadeOf(kind: Lined, id: Id): Id[] {
  const rows = getDb()
    .prepare(
      `SELECT t.id FROM refresh_lines l JOIN ${TABLES[kind]} t ON t.id = l.${kind}_id WHERE l.of_id = ?1
         OR EXISTS (SELECT 1 FROM json_each(l.of_json, '$.before') WHERE value = ?1) ORDER BY t.created_at, t.rowid`,
    )
    .all(id) as Row[];
  return rows.map((r) => r.id as string).filter((made) => nearestBefore(kind, made) === id);
}
