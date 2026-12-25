// Examples beside the numbers, chosen by a stated rule (#123), and the posts of a selection whose
// comments were read.

import { countedStance } from '../../shared/commentNumbers.js';
import { EXAMPLE_GROUPS, type CommentedPosts, type CommentExample, type CommentExamples, type CommentSettings } from '../../shared/comments.js';
import type { Id } from '../../shared/types.js';
import { getDb, json, type Row } from '../sqlite.js';
import { judgedComments, type StoredComment } from './commentAnswers.js';
import { commentUrl } from './commentEntries.js';
import { rulesOf } from './comments.js';
import { postUrl } from './posts.js';

/**
 * Emoji and signs alone are judged like any comment, and say too little to stand as an example. Some
 * emoji are a digit or a letter with a mark after it that makes them one, such as 1️⃣ and ℹ️.
 */
const SAYS_SOMETHING = /[\p{L}\p{N}](?![\u{FE0F}\u{20E3}])/u;

/** How many of each group. */
const PER_GROUP = 3;

/**
 * Up to three comments of each stance and of the hostile ones, of one post or of the whole set: the
 * ones Jev was surest of, then those with the most reactions. Only commenters' comments, never two of
 * one account or of the same words, and nothing about who wrote one: across the posts of a set even
 * the number would list what one account wrote. null when the set or the post isn't there.
 */
export function commentExamples(setId: Id, postId: number | null): CommentExamples | null {
  const db = getDb();
  const set = db.prepare('SELECT settings FROM comment_sets WHERE id = ?').get(setId) as Row | undefined;
  if (!set) return null;
  const settings = json<CommentSettings>(set.settings, {} as CommentSettings);
  const posts = db
    .prepare(
      `SELECT cp.post_id, p.msg_id, p.channel_tg_id, p.text, ch.username FROM comment_posts cp
       JOIN collection_posts p ON p.id = cp.post_id
       LEFT JOIN collection_channels ch ON ch.collection_id = p.collection_id AND ch.tg_id = p.channel_tg_id
       WHERE cp.set_id = ? ${postId === null ? '' : 'AND cp.post_id = ?'}`,
    )
    .all(setId, ...(postId === null ? [] : [postId])) as Row[];
  if (postId !== null && posts.length === 0) return null;
  const comments = judgedComments(setId, postId ?? undefined);

  type Candidate = { postId: number; comment: StoredComment; sure: number; url: string };
  const candidates = Object.fromEntries(EXAMPLE_GROUPS.map((g) => [g, [] as Candidate[]])) as Record<(typeof EXAMPLE_GROUPS)[number], Candidate[]>;
  for (const post of posts) {
    const id = Number(post.post_id);
    const rules = rulesOf(settings, post.text as string);
    const url = postUrl((post.username as string | null) ?? null, post.channel_tg_id as string, Number(post.msg_id));
    for (const comment of comments.get(id)?.chosen ?? []) {
      if (comment.sender !== 'commenter' || !SAYS_SOMETHING.test(comment.words)) continue;
      const add = (group: (typeof EXAMPLE_GROUPS)[number], sure: number) =>
        candidates[group].push({ postId: id, comment, sure, url: commentUrl(url, comment.msgId) });
      const stance = countedStance(comment, rules);
      // Unrelated and unsure are no example of a stance.
      if (stance === 'support' || stance === 'oppose' || stance === 'mixed') add(stance, comment.confidence ?? 0);
      if (typeof comment.hostile === 'number' && comment.hostile >= rules.hostileFrom) add('hostile', comment.hostile);
    }
  }

  const taken = new Set<number | string>();
  const examples = {} as CommentExamples['examples'];
  for (const group of EXAMPLE_GROUPS) {
    candidates[group].sort(
      (a, b) => b.sure - a.sure || b.comment.reactions - a.comment.reactions || a.postId - b.postId || a.comment.msgId - b.comment.msgId,
    );
    const chosen: CommentExample[] = [];
    for (const { postId: id, comment, url } of candidates[group]) {
      if (chosen.length === PER_GROUP) break;
      const words = comment.words.trim().replace(/\s+/g, ' ').toLowerCase();
      if (taken.has(comment.commenterId!) || taken.has(words)) continue;
      taken.add(comment.commenterId!).add(words);
      chosen.push({ postId: id, date: comment.date, text: comment.words, url });
    }
    examples[group] = chosen;
  }
  return { examples };
}

export function commentedPosts(selectionId: Id): CommentedPosts {
  const rows = getDb()
    .prepare(
      `SELECT s.id AS set_id, cp.post_id, p.channel_tg_id, p.msg_id FROM comment_sets s JOIN comment_posts cp ON cp.set_id = s.id
       JOIN collection_posts p ON p.id = cp.post_id
       WHERE s.selection_id = ? AND EXISTS (SELECT 1 FROM comments c WHERE c.set_id = cp.set_id AND c.post_id = cp.post_id AND c.context = 0)
       ORDER BY s.created_at, s.rowid`,
    )
    .all(selectionId) as Row[];
  // The sets come oldest first, so a later one takes a post over.
  const newest = new Map(
    rows.map((r) => [Number(r.post_id), { channelId: r.channel_tg_id as string, msgId: Number(r.msg_id), postId: Number(r.post_id), setId: r.set_id as Id }]),
  );
  return { posts: [...newest.values()] };
}
