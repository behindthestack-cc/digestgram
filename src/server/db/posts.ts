// The posts of a collection, and where one is on Telegram.

import type { Id } from '../../shared/types.js';
import { getDb, type Row } from '../sqlite.js';

/** Where a post is on Telegram; one of a channel without a public name opens for its members only. */
export function postUrl(username: string | null | undefined, channelTgId: string, msgId: number): string {
  return username ? `https://t.me/${username}/${msgId}` : `https://t.me/c/${channelTgId.replace(/^-100/, '')}/${msgId}`;
}

/** The text and the channel's name of every post of a collection, as they are sent to Jev. */
export function postTexts(collectionId: Id): Map<number, { channel: string; text: string }> {
  const rows = getDb()
    .prepare(
      `SELECT p.id, p.text, COALESCE(c.title, p.channel_tg_id) AS title FROM collection_posts p
       LEFT JOIN collection_channels c ON c.collection_id = p.collection_id AND c.tg_id = p.channel_tg_id
       WHERE p.collection_id = ?`,
    )
    .all(collectionId) as Row[];
  return new Map(rows.map((r) => [Number(r.id), { channel: r.title as string, text: r.text as string }]));
}

/**
 * Every post of a collection with what the prefilter looks at, in the order in which it was read: a
 * post's number counts up as the walk stores it, and the conversion of 0.4.0 kept the numbers of old runs.
 */
export function postsInReadingOrder(collectionId: Id): ReadPost[] {
  const rows = getDb()
    .prepare('SELECT id, channel_tg_id, msg_id, date, text, views, forwards, is_forward FROM collection_posts WHERE collection_id = ? ORDER BY id')
    .all(collectionId) as Row[];
  return rows.map((r) => ({
    id: Number(r.id),
    channelTgId: r.channel_tg_id as string,
    msgId: r.msg_id as number,
    date: r.date as number,
    text: r.text as string,
    views: r.views as number,
    forwards: r.forwards as number,
    isForward: Boolean(r.is_forward),
  }));
}

export interface ReadPost {
  id: number;
  channelTgId: string;
  msgId: number;
  date: number;
  text: string;
  views: number;
  forwards: number;
  isForward: boolean;
}
