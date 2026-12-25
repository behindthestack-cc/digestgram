// Posts, as a selection sees them.

import type { CommentCount, Reactions } from '../../shared/postCounts.js';
import type { Id, JevVerdict, LlmVerdict, PostRecord } from '../../shared/types.js';
import { getDb, json, type Row } from '../sqlite.js';

/** Where a post is on Telegram; one of a channel without a public name opens for its members only. */
export function postUrl(username: string | null | undefined, channelTgId: string, msgId: number): string {
  return username ? `https://t.me/${username}/${msgId}` : `https://t.me/c/${channelTgId.replace(/^-100/, '')}/${msgId}`;
}

function rowToPost(r: Row): PostRecord {
  const username = (r.channel_username as string) ?? null;
  const msgId = r.msg_id as number;
  return {
    id: Number(r.id),
    channelTgId: r.channel_tg_id as string,
    channelTitle: (r.channel_title as string) ?? undefined,
    channelUsername: username,
    msgId,
    date: r.date as number,
    text: r.text as string,
    views: r.views as number,
    forwards: r.forwards as number,
    isForward: Boolean(r.is_forward),
    hasMedia: Boolean(r.has_media),
    links: json<string[]>(r.links_json, []),
    comments: (r.comments as CommentCount | null) ?? 'unknown',
    reactions: json<Reactions>(r.reactions_json, 'unknown'),
    url: postUrl(username, r.channel_tg_id as string, msgId),
    prefilter: r.prefilter as 'keep' | 'drop',
    prefilterReason: (r.prefilter_reason as string) ?? null,
    jev: json<JevVerdict | null>(r.jev_json, null),
    llm: json<LlmVerdict | null>(r.llm_json, null),
  };
}

/**
 * The posts of a selection's collection with the verdicts of that selection, newest first: all of
 * them unless `limit` is given. A limit drops the oldest posts silently. A post the selection has
 * not judged counts as kept by the prefilter, with no reason and no Jev verdict. The filter verdicts
 * are those of `analysisId`; without it no post has one.
 */
export function listPosts(
  selectionId: Id,
  opts: { stage?: 'all' | 'prefilter' | 'jev' | 'llm'; channelTgId?: string; limit?: number; analysisId?: Id; ids?: number[] } = {},
): PostRecord[] {
  const prefilter = "COALESCE(v.prefilter, 'keep')";
  const where: string[] = ['s.id = ?'];
  const params: (string | number)[] = [opts.analysisId ?? '', selectionId];
  if (opts.stage === 'prefilter') where.push(`${prefilter} = 'keep'`);
  if (opts.stage === 'jev') where.push(`${prefilter} = 'keep' AND v.jev_json IS NOT NULL AND json_extract(v.jev_json, '$.keep') = 1`);
  if (opts.stage === 'llm') where.push("f.llm_json IS NOT NULL AND json_extract(f.llm_json, '$.keep') = 1");
  if (opts.channelTgId) {
    where.push('p.channel_tg_id = ?');
    params.push(opts.channelTgId);
  }
  if (opts.ids) {
    where.push(`p.id IN (${opts.ids.map(() => '?').join(', ') || 'NULL'})`);
    params.push(...opts.ids);
  }
  if (opts.limit !== undefined) params.push(opts.limit);
  // Posts of one date: in one channel's list by message number, except at the stages 'prefilter' and
  // 'jev'. There and in a whole collection the prefilter's drops come first, then the order in which
  // the posts were read. The indexes of earlier releases gave this order.
  const byMessage = opts.channelTgId && opts.stage !== 'prefilter' && opts.stage !== 'jev';
  const tieBreak = byMessage ? 'p.msg_id' : `${prefilter}, p.id`;
  const rows = getDb()
    .prepare(
      `SELECT p.*, ${prefilter} AS prefilter, v.prefilter_reason, v.jev_json, f.llm_json,
         c.title AS channel_title, c.username AS channel_username
       FROM selections s
       JOIN collection_posts p ON p.collection_id = s.collection_id
       LEFT JOIN selection_posts v ON v.selection_id = s.id AND v.post_id = p.id
       LEFT JOIN filter_verdicts f ON f.analysis_id = ? AND f.post_id = p.id
       LEFT JOIN collection_channels c ON c.collection_id = p.collection_id AND c.tg_id = p.channel_tg_id
       WHERE ${where.join(' AND ')}
       ORDER BY p.date DESC, ${tieBreak}
       ${opts.limit === undefined ? '' : 'LIMIT ?'}`,
    )
    .all(...params) as Row[];
  return rows.map(rowToPost);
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
