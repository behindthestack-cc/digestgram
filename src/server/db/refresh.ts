// The stored refreshes and their steps (#161).

import type { Id } from '../../shared/types.js';
import { getDb, json, newId, nowIso, type Row } from '../sqlite.js';
import { inTransaction } from './parts.js';

export interface StoredRefresh<Plan, Step> {
  id: Id;
  projectId: Id;
  collectionId: Id;
  plan: Plan;
  steps: Step[];
  createdAt: string;
}

export function insertRefresh(projectId: Id, collectionId: Id, plan: unknown, steps: unknown[]): Id {
  const id = newId('ref');
  inTransaction(() => {
    const d = getDb();
    d.prepare('INSERT INTO refreshes (id, project_id, collection_id, plan, created_at) VALUES (?, ?, ?, ?, ?)').run(
      id,
      projectId,
      collectionId,
      JSON.stringify(plan),
      nowIso(),
    );
    const insert = d.prepare('INSERT INTO refresh_steps (refresh_id, number, step) VALUES (?, ?, ?)');
    steps.forEach((step, i) => insert.run(id, i + 1, JSON.stringify(step)));
  });
  return id;
}

export function getRefresh<Plan, Step>(id: Id): StoredRefresh<Plan, Step> | null {
  const row = getDb().prepare('SELECT * FROM refreshes WHERE id = ?').get(id) as Row | undefined;
  if (!row) return null;
  const steps = getDb().prepare('SELECT step FROM refresh_steps WHERE refresh_id = ? ORDER BY number').all(id) as Row[];
  return {
    id,
    projectId: row.project_id as string,
    collectionId: row.collection_id as string,
    plan: json<Plan>(row.plan, null as Plan),
    steps: steps.map((s) => json<Step>(s.step, null as Step)),
    createdAt: row.created_at as string,
  };
}

export function saveStep(refreshId: Id, number: number, step: unknown): void {
  getDb().prepare('UPDATE refresh_steps SET step = ? WHERE refresh_id = ? AND number = ?').run(JSON.stringify(step), refreshId, number);
}

/** The refreshes of a collection, newest first. */
export function refreshIdsOf(collectionId: Id): Id[] {
  const rows = getDb().prepare('SELECT id FROM refreshes WHERE collection_id = ? ORDER BY created_at DESC, rowid DESC').all(collectionId) as Row[];
  return rows.map((r) => r.id as string);
}

export interface OldAnalysis {
  id: Id;
  kind: string;
  snapshot: string | null;
  createdAt: string;
  digestTitle: string | null;
}

export function analysesOf(selectionId: Id): OldAnalysis[] {
  const rows = getDb()
    .prepare(
      `SELECT a.id, a.kind, a.snapshot, a.created_at, (SELECT g.title FROM digests g WHERE g.analysis_id = a.id ORDER BY g.created_at LIMIT 1) AS title
       FROM analyses a WHERE a.selection_id = ? ORDER BY a.created_at, a.rowid`,
    )
    .all(selectionId) as Row[];
  return rows.map((r) => ({
    id: r.id as string,
    kind: r.kind as string,
    snapshot: (r.snapshot as string | null) ?? null,
    createdAt: r.created_at as string,
    digestTitle: (r.title as string | null) ?? null,
  }));
}

/** The channels and edges of a walk that is kept with a merged collection's part. */
export function partWalk(partId: number): { channels: Row[]; edges: { from: string; to: string }[] } {
  return {
    channels: getDb().prepare('SELECT * FROM part_channels WHERE part_id = ? ORDER BY depth, tg_id').all(partId) as Row[],
    edges: (getDb().prepare('SELECT from_tg_id, to_tg_id FROM part_edges WHERE part_id = ? ORDER BY from_tg_id, to_tg_id').all(partId) as Row[]).map((r) => ({
      from: r.from_tg_id as string,
      to: r.to_tg_id as string,
    })),
  };
}

/** The run of one kind that made a selection, comment set or analysis; its cost and time are what the old one took. */
export function oldRun(column: 'selection_id' | 'collection_id' | 'analysis_id' | 'comment_set_id' | 'digest_id', id: Id, kind: string): { costUsd: number; durationMs: number | null; statsJson: string; selectionId: Id | null } | null {
  const row = getDb()
    .prepare(`SELECT stats_json, selection_id FROM runs WHERE ${column} = ? AND kind = ? ORDER BY created_at, rowid LIMIT 1`)
    .get(id, kind) as Row | undefined;
  if (!row) return null;
  const stats = json<{ cost?: { totalUsd?: number }; durationMs?: number | null }>(row.stats_json, {});
  return {
    costUsd: stats.cost?.totalUsd ?? 0,
    durationMs: stats.durationMs ?? null,
    statsJson: row.stats_json as string,
    selectionId: (row.selection_id as string | null) ?? null,
  };
}

export function nameAndTime(selectionId: Id): { name: string | null; createdAt: string } {
  const row = getDb().prepare('SELECT name, created_at FROM selections WHERE id = ?').get(selectionId) as Row | undefined;
  return { name: (row?.name as string | null | undefined) ?? null, createdAt: (row?.created_at as string | undefined) ?? '' };
}
