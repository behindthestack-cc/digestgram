// Collections: their channels, edges, posts and snapshot.

import type { PostCounts } from '../../shared/postCounts.js';
import type { ChannelRecord, ChannelStats, Id } from '../../shared/types.js';
import { parseCollectionSnapshot, recorded, unknown, type CollectionSnapshot, type Value } from '../snapshot.js';
import { getDb, json, nowIso, type Row } from '../sqlite.js';
import { inTransaction, mustBeBeingMade } from './parts.js';

export function emptyChannelStats(): ChannelStats {
  return {
    postsFetched: 0,
    postsAfterPrefilter: 0,
    postsAfterJev: 0,
    meanRelevance: 0,
    meanSignal: 0,
    keptRatio: 0,
  };
}

export function upsertChannel(collectionId: Id, ch: ChannelRecord): void {
  mustBeBeingMade('collection', collectionId);
  getDb()
    .prepare(
      `INSERT INTO collection_channels
        (collection_id, tg_id, username, title, about, participants, depth, discovered_via, status, score, reason, stats_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(collection_id, tg_id) DO UPDATE SET
        username = excluded.username,
        title = excluded.title,
        about = COALESCE(excluded.about, collection_channels.about),
        participants = COALESCE(excluded.participants, collection_channels.participants),
        status = excluded.status,
        score = COALESCE(excluded.score, collection_channels.score),
        reason = COALESCE(excluded.reason, collection_channels.reason),
        stats_json = excluded.stats_json`,
    )
    .run(
      collectionId,
      ch.tgId,
      ch.username,
      ch.title,
      ch.about,
      ch.participants,
      ch.depth,
      ch.discoveredVia,
      ch.status,
      ch.score,
      ch.reason,
      JSON.stringify(ch.stats),
    );
}

export function listChannels(collectionId: Id): ChannelRecord[] {
  const rows = getDb()
    .prepare('SELECT * FROM collection_channels WHERE collection_id = ? ORDER BY depth ASC, COALESCE(score, 0) DESC, tg_id ASC')
    .all(collectionId) as Row[];
  return rows.map((r) => ({
    tgId: r.tg_id as string,
    username: (r.username as string) ?? null,
    title: r.title as string,
    about: (r.about as string) ?? null,
    participants: (r.participants as number) ?? null,
    depth: r.depth as number,
    discoveredVia: (r.discovered_via as string) ?? null,
    status: r.status as ChannelRecord['status'],
    score: (r.score as number) ?? null,
    reason: (r.reason as string) ?? null,
    stats: json<ChannelStats>(r.stats_json, emptyChannelStats()),
  }));
}

export function addEdge(collectionId: Id, from: string, to: string): void {
  mustBeBeingMade('collection', collectionId);
  getDb()
    .prepare('INSERT OR IGNORE INTO collection_edges (collection_id, from_tg_id, to_tg_id) VALUES (?, ?, ?)')
    .run(collectionId, from, to);
}

export function listEdges(collectionId: Id): { from: string; to: string }[] {
  const rows = getDb()
    .prepare('SELECT from_tg_id, to_tg_id FROM collection_edges WHERE collection_id = ? ORDER BY from_tg_id, to_tg_id')
    .all(collectionId) as Row[];
  return rows.map((r) => ({ from: r.from_tg_id as string, to: r.to_tg_id as string }));
}

/** A post as it was read. Its numbers are absent when Telegram didn't say. */
export interface NewPost extends Partial<PostCounts> {
  channelTgId: string;
  msgId: number;
  date: number;
  text: string;
  views: number;
  forwards: number;
  isForward: boolean;
  hasMedia: boolean;
  links: string[];
}

export function insertPosts(collectionId: Id, posts: NewPost[]): void {
  mustBeBeingMade('collection', collectionId);
  if (posts.length === 0) return;
  const stmt = getDb().prepare(
    `INSERT INTO collection_posts
      (collection_id, channel_tg_id, msg_id, date, text, views, forwards, is_forward, has_media, links_json, comments, reactions_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(collection_id, channel_tg_id, msg_id) DO NOTHING`,
  );
  inTransaction(() => {
    for (const p of posts) {
      stmt.run(
        collectionId,
        p.channelTgId,
        p.msgId,
        p.date,
        p.text,
        p.views,
        p.forwards,
        p.isForward ? 1 : 0,
        p.hasMedia ? 1 : 0,
        JSON.stringify(p.links),
        p.comments === undefined || p.comments === 'unknown' ? null : p.comments,
        p.reactions === undefined || p.reactions === 'unknown' ? null : JSON.stringify(p.reactions),
      );
    }
  });
}

/** What shaped a collection; null when there is none or it was made without a snapshot. */
export function collectionSnapshot(collectionId: Id): CollectionSnapshot | null {
  const row = getDb().prepare('SELECT snapshot FROM collections WHERE id = ?').get(collectionId) as Row | undefined;
  return row?.snapshot ? parseCollectionSnapshot(row.snapshot as string) : null;
}

/**
 * Note that the reading of a collection ended now. Only the moment of a walk that is still going on
 * can be noted; a walk that ended otherwise, such as with a stopped server, leaves it unknown.
 */
export function noteReadEnded(collectionId: Id): void {
  getDb()
    .prepare("UPDATE collections SET read_ended = ? WHERE id = ? AND status = 'being_made'")
    .run(JSON.stringify(recorded(nowIso())), collectionId);
}

/** When the reading of a collection ended, as an ISO time with its origin. */
export function readEndedOf(collectionId: Id): Value<string> {
  const row = getDb().prepare('SELECT read_ended FROM collections WHERE id = ?').get(collectionId) as Row | undefined;
  return json<Value<string>>(row?.read_ended, unknown);
}
