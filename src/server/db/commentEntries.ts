// The comments of a set as an analysis reads them (#125).

import { BLANKS, getDb, json, type Row } from '../sqlite.js';
import type { SetComment } from '../readers/entries.js';
import type { CommentSettings } from '../../shared/comments.js';
import type { FormCommentSet } from '../../shared/questionForm.js';
import type { Id } from '../../shared/types.js';

/** A set that can be read by an analysis of its selection; null when there is none. */
export function readableSet(setId: Id, selectionId: Id): { settings: CommentSettings; fetchedAt: string } | null {
  const row = getDb()
    .prepare("SELECT settings, created_at FROM comment_sets WHERE id = ? AND selection_id = ? AND status = 'finished'")
    .get(setId, selectionId) as Row | undefined;
  return row ? { settings: json<CommentSettings>(row.settings, {} as CommentSettings), fetchedAt: row.created_at as string } : null;
}

/** The sets an analysis of the selection can read, the latest first. */
export function readableSets(selectionId: Id): FormCommentSet[] {
  const rows = getDb()
    .prepare(
      `SELECT s.id, s.created_at, s.settings, count(*) AS comments, count(DISTINCT c.post_id) AS posts,
         sum(c.sender = 'commenter' AND trim(p.text, @blanks) <> '') AS judgeable,
         sum(c.sender = 'commenter' AND trim(p.text, @blanks) <> '' AND NOT EXISTS (SELECT 1 FROM comment_answers a
           WHERE a.set_id = c.set_id AND a.post_id = c.post_id AND a.msg_id = c.msg_id AND a.question = 'stance' AND a.answer IS NOT NULL)) AS unjudged
       FROM comment_sets s JOIN comments c ON c.set_id = s.id AND c.context = 0 AND trim(c.text, @blanks) <> ''
       JOIN collection_posts p ON p.id = c.post_id
       WHERE s.selection_id = @selection AND s.status = 'finished' GROUP BY s.id ORDER BY s.created_at DESC, s.id DESC`,
    )
    .all({ selection: selectionId, blanks: BLANKS }) as Row[];
  return rows.map((r) => ({
    id: r.id as Id,
    createdAt: r.created_at as string,
    way: json<CommentSettings>(r.settings, {} as CommentSettings).choose,
    comments: Number(r.comments),
    posts: Number(r.posts),
    judgeable: Number(r.judgeable),
    unjudged: Number(r.unjudged),
  }));
}

export const commentSetExists = (setId: Id): boolean => getDb().prepare('SELECT 1 FROM comment_sets WHERE id = ?').get(setId) !== undefined;

/** By post: the stored comments of a set, also those that are only there for context. */
export function setComments(setId: Id, onlyPost?: number): Map<number, SetComment[]> {
  const rows = getDb()
    .prepare(
      `SELECT c.post_id, c.msg_id, c.date, c.text, c.reply_to, c.sender, m.number, c.context
       FROM comments c LEFT JOIN commenters m ON m.id = c.commenter_id WHERE c.set_id = ? AND (? IS NULL OR c.post_id = ?) ORDER BY c.post_id, c.msg_id`,
    )
    .all(setId, onlyPost ?? null, onlyPost ?? null) as Row[];
  const byPost = new Map<number, SetComment[]>();
  for (const r of rows) {
    const postId = Number(r.post_id);
    if (!byPost.has(postId)) byPost.set(postId, []);
    byPost.get(postId)!.push({
      msgId: Number(r.msg_id),
      date: Number(r.date),
      text: r.text as string,
      replyTo: r.reply_to === null ? null : Number(r.reply_to),
      sender: r.sender as SetComment['sender'],
      commenter: r.number === null ? null : Number(r.number),
      context: Boolean(r.context),
    });
  }
  return byPost;
}

/** By post: how many comments it has as far as the set says; null when unknown. */
export function commentTotals(setId: Id): Map<number, number | null> {
  const rows = getDb().prepare('SELECT post_id, state, total, number FROM comment_posts WHERE set_id = ?').all(setId) as Row[];
  return new Map(
    rows.map((r) => {
      const known = r.state === 'none' ? 0 : (r.total ?? r.number);
      return [Number(r.post_id), known === null ? null : Number(known)];
    }),
  );
}

/** The link to a comment, from the link to its post. */
export const commentUrl = (postLink: string, msgId: number): string => `${postLink}?comment=${msgId}`;

/** Who wrote these comments, by kind, when, what and in answer to which; those that are gone are missing. */
export function commentsByMsg(setId: Id, postIds: number[]): Map<string, { sender: SetComment['sender']; date: number; text: string; replyTo: number | null }> {
  const rows = getDb()
    .prepare('SELECT post_id, msg_id, sender, date, text, reply_to FROM comments WHERE set_id = ? AND post_id IN (SELECT value FROM json_each(?))')
    .all(setId, JSON.stringify(postIds)) as Row[];
  return new Map(rows.map((r) => [`${r.post_id}:${r.msg_id}`, { sender: r.sender as SetComment['sender'], date: Number(r.date), text: r.text as string, replyTo: r.reply_to === null ? null : Number(r.reply_to) }]));
}
