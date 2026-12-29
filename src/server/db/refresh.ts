// The stored refreshes and their steps (#161).

import type { RefreshOf } from '../../shared/refresh.js';
import type { ChannelRecord, Id } from '../../shared/types.js';
import type { Value } from '../snapshot.js';
import { getDb, json, newId, nowIso, type Row } from '../sqlite.js';
import { inTransaction } from './parts.js';
import { lineBefore } from './refreshLine.js';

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

/** The refresh that has a step made by this run; null where none has. */
export function refreshOfRun(runId: Id): Id | null {
  const row = getDb().prepare("SELECT refresh_id FROM refresh_steps WHERE json_extract(step, '$.runId') = ?").get(runId) as Row | undefined;
  return (row?.refresh_id as string | undefined) ?? null;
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

/** What is kept of a channel that a walk found, without its counts. */
export type WalkedChannel = Pick<ChannelRecord, 'tgId' | 'username' | 'title' | 'about' | 'participants' | 'depth' | 'discoveredVia' | 'status'>;

/** The channels and edges of a walk that is kept with a merged collection's part. */
export function partWalk(partId: number): { channels: WalkedChannel[]; edges: { from: string; to: string }[] } {
  return {
    channels: (getDb().prepare('SELECT * FROM part_channels WHERE part_id = ? ORDER BY depth, tg_id').all(partId) as Row[]).map((r) => ({
      tgId: r.tg_id as string,
      username: (r.username as string | null) ?? null,
      title: r.title as string,
      about: (r.about as string | null) ?? null,
      participants: r.participants === null ? null : Number(r.participants),
      depth: Number(r.depth),
      discoveredVia: (r.discovered_via as string | null) ?? null,
      status: r.status as ChannelRecord['status'],
    })),
    edges: (getDb().prepare('SELECT from_tg_id, to_tg_id FROM part_edges WHERE part_id = ? ORDER BY from_tg_id, to_tg_id').all(partId) as Row[]).map((r) => ({
      from: r.from_tg_id as string,
      to: r.to_tg_id as string,
    })),
  };
}

/**
 * The channels in the order in which the walk read them. Of a text that several channels posted the
 * first one read is kept, so another order would leave out other posts. It is the order of the posts,
 * also in a merged collection; those without a post come last.
 */
export function inReadingOrder<C extends { tgId: string }>(channels: C[], from: { collectionId: Id } | { partId: number }): C[] {
  const [sql, id] =
    'partId' in from
      ? ['SELECT p.channel_tg_id AS channel, min(p.id) AS first FROM post_origins o JOIN collection_posts p ON p.id = o.post_id WHERE o.part_id = ? GROUP BY 1', from.partId]
      : ['SELECT channel_tg_id AS channel, min(id) AS first FROM collection_posts WHERE collection_id = ? GROUP BY 1', from.collectionId];
  const first = new Map((getDb().prepare(sql).all(id) as Row[]).map((r) => [r.channel as string, Number(r.first)]));
  const placeOf = (c: C) => first.get(c.tgId) ?? Number.MAX_SAFE_INTEGER;
  return [...channels].sort((a, b) => placeOf(a) - placeOf(b));
}

export interface OldRun {
  /** The seconds it took; null when unknown. */
  seconds: number | null;
  /** The selection with the criteria where its walk had a topic of its own, or else the walk's. */
  selectionId: Id | null;
  /** The selection that holds the walk's own answers, of a walk with a topic of its own. */
  walkSelectionId: Id | null;
}

/** The run of one kind that made a collection, selection, comment set or analysis. */
export function oldRun(column: 'selection_id' | 'collection_id' | 'analysis_id' | 'comment_set_id', id: Id, kind: string): OldRun | null {
  const row = getDb()
    .prepare(
      `SELECT r.stats_json, r.selection_id, r.created_at, r.analysis_id, c.read_ended FROM runs r LEFT JOIN collections c ON c.id = r.collection_id
       WHERE r.${column} = ? AND r.kind = ? ORDER BY r.created_at, r.rowid LIMIT 1`,
    )
    .get(id, kind) as Row | undefined;
  if (!row) return null;
  const stats = json<{ durationMs?: number | null; walkTopic?: { selectionId: Id } }>(row.stats_json, {});
  let ms = stats.durationMs ?? null;
  // Up to the end of its reading such a run was a walk, and after it wrote its digest.
  if (kind === 'walk' && row.analysis_id !== null && ms !== null) {
    const ended = json<Value<string>>(row.read_ended, { origin: 'unknown' });
    const reading = ended.origin === 'recorded' ? Date.parse(ended.recorded) - Date.parse(row.created_at as string) : null;
    ms = reading === null || reading > ms ? null : column === 'analysis_id' ? ms - reading : reading;
  }
  return {
    seconds: ms === null ? null : Math.ceil(ms / 1000),
    selectionId: (row.selection_id as string | null) ?? null,
    walkSelectionId: stats.walkTopic?.selectionId ?? null,
  };
}

/** A post as Jev would be asked about it, with the name that it has in every collection. */
export interface PostForJev {
  postId: number;
  key: string;
  channel: string;
  text: string;
}

/** The posts that got past the prefilter of a selection; without one all that have a text. */
export function postsForJev(collectionId: Id, selectionId: Id | null): PostForJev[] {
  const rows = getDb()
    .prepare(
      `SELECT p.id, p.channel_tg_id, p.msg_id, p.text, c.title FROM collection_posts p
       LEFT JOIN collection_channels c ON c.collection_id = p.collection_id AND c.tg_id = p.channel_tg_id
       WHERE p.collection_id = ?1 AND ${selectionId ? "p.id IN (SELECT post_id FROM selection_posts WHERE selection_id = ?2 AND prefilter = 'keep')" : "p.text <> '' AND ?2 IS NULL"}
       ORDER BY p.id`,
    )
    .all(collectionId, selectionId) as Row[];
  return rows.map((r) => ({ postId: Number(r.id), key: `${r.channel_tg_id}:${r.msg_id}`, channel: (r.title as string | null) ?? '', text: r.text as string }));
}

/** What a selection is named as in a line, while it is there. */
export function selectionAsOf(id: Id): RefreshOf | null {
  const { name, createdAt } = nameAndTime(id);
  return createdAt ? { id, name, createdAt, ...lineBefore('selection', id) } : null;
}

export function nameAndTime(selectionId: Id): { name: string | null; createdAt: string } {
  const row = getDb().prepare('SELECT name, created_at FROM selections WHERE id = ?').get(selectionId) as Row | undefined;
  return { name: (row?.name as string | null | undefined) ?? null, createdAt: (row?.created_at as string | undefined) ?? '' };
}
