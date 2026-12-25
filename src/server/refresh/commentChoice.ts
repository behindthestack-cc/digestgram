// The settings a comment set was fetched with, as a choice for the next fetch.

import { getDb } from '../db.js';
import type { CommentChoice, CommentSettings } from '../../shared/comments.js';
import type { Id } from '../../shared/types.js';

export function setRecordOf(setId: Id): { choice: CommentChoice; marked?: number[]; markedMessages: string[]; words: string } | null {
  const row = getDb().prepare('SELECT settings FROM comment_sets WHERE id = ?').get(setId) as Record<string, unknown> | undefined;
  if (!row) return null;
  const s = JSON.parse(row.settings as string) as CommentSettings;
  const marked =
    s.posts === 'marked'
      ? (getDb()
          .prepare('SELECT p.id, p.channel_tg_id, p.msg_id FROM comment_posts c JOIN collection_posts p ON p.id = c.post_id WHERE c.set_id = ?')
          .all(setId) as Record<string, unknown>[])
      : [];
  return {
    ...(s.posts === 'marked' ? { marked: marked.map((r) => Number(r.id)) } : {}),
    /** By their names, which they have in every collection. */
    markedMessages: marked.map((r) => `${r.channel_tg_id}:${r.msg_id}`),
    choice: {
      choose: s.choose,
      share: s.share ?? null,
      posts: s.posts,
      ...(s.most === null ? {} : { most: s.most }),
      perPost: s.perPost,
      total: s.total,
    },
    words: `up to ${s.perPost} comments of a post and ${s.total.toLocaleString('en-US')} in all, ${s.posts === 'all' ? 'of every kept post' : s.posts === 'most' ? `of the ${s.most} posts with the most` : 'of the posts you marked'}`,
  };
}
