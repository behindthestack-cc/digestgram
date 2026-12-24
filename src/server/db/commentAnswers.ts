// What Jev said of the comments, and which comments are counted.

import type { PostThread, ReadAnswer } from '../comments/question.js';
import { countedStance, standingOf, type CountedComment, type CountingRules, type Stance } from '../../shared/commentNumbers.js';
import type { CommentQuestion, ShownBy, StoredAnswer } from '../../shared/comments.js';
import type { Id } from '../../shared/types.js';
import { getDb, json, type Row } from '../sqlite.js';
import { inTransaction } from './parts.js';

/** The questions a comment is asked under this post. */
const questionsOf = (postHasText: boolean): CommentQuestion[] => (postHasText ? ['stance', 'hostile'] : ['hostile']);

export const hasText = (text: string) => text.trim() !== '';

/** A comment with what is stored about it, as the numbers and the job need it. */
export interface StoredComment extends CountedComment {
  msgId: number;
  words: string;
  replyTo: number | null;
  date: number;
  reactions: number;
  /** The commenter's row, never sent anywhere; null where no commenter wrote it. */
  commenterId: number | null;
  probabilities: { stance?: Partial<Record<Stance, number>>; hostile?: number };
}

/** The stored comments of a post. The two are kept apart here, so that nobody counts or asks about the wrong ones. */
export interface StoredThread {
  chosen: StoredComment[];
  /** Not chosen, only answered by a chosen one: sent along to say what is answered, never judged or counted. */
  context: StoredComment[];
}

/**
 * The comments of a set by post, with their answers. Every number and every request starts here.
 */
export function judgedComments(setId: Id, postId?: number): Map<number, StoredThread> {
  const rows = getDb()
    .prepare(
      `SELECT c.post_id, c.msg_id, c.text, c.reply_to, c.sender, c.context, c.date, c.reactions, c.commenter_id, a.question, a.answer
       FROM comments c
       LEFT JOIN comment_answers a ON a.set_id = c.set_id AND a.post_id = c.post_id AND a.msg_id = c.msg_id
       WHERE c.set_id = ? ${postId === undefined ? '' : 'AND c.post_id = ?'} ORDER BY c.post_id, c.msg_id`,
    )
    .all(setId, ...(postId === undefined ? [] : [postId])) as Row[];
  const out = new Map<number, StoredThread>();
  let last: StoredComment | null = null;
  let lastPost = -1;
  for (const r of rows) {
    const post = Number(r.post_id);
    if (!out.has(post)) out.set(post, { chosen: [], context: [] });
    if (post !== lastPost || last?.msgId !== Number(r.msg_id)) {
      lastPost = post;
      last = {
        msgId: Number(r.msg_id),
        words: r.text as string,
        text: hasText(r.text as string),
        replyTo: r.reply_to === null ? null : Number(r.reply_to),
        sender: r.sender as StoredComment['sender'],
        date: Number(r.date),
        reactions: Number(r.reactions),
        commenterId: r.commenter_id === null ? null : Number(r.commenter_id),
        probabilities: {},
      };
      out.get(post)![r.context ? 'context' : 'chosen'].push(last);
    }
    if (r.question === null) continue;
    const answer = json<StoredAnswer | null>(r.answer, null);
    if (r.question === 'stance') {
      const said = answer && 'choice' in answer ? answer : null;
      last.stance = said?.choice ?? null;
      last.confidence = said?.confidence ?? said?.probabilities?.[said.choice] ?? null;
      if (said?.probabilities) last.probabilities.stance = said.probabilities;
    } else if (r.question === 'hostile') {
      last.hostile = answer && 'noul' in answer ? answer.noul : null;
      if (typeof last.hostile === 'number') last.probabilities.hostile = last.hostile;
    }
  }
  return out;
}

/** The posts of a set with their text, those the set serves first before the others. */
function postTexts(setId: Id): { postId: number; text: string }[] {
  const rows = getDb()
    .prepare('SELECT cp.post_id, p.text FROM comment_posts cp JOIN collection_posts p ON p.id = cp.post_id WHERE cp.set_id = ? ORDER BY cp.position')
    .all(setId) as Row[];
  return rows.map((r) => ({ postId: Number(r.post_id), text: r.text as string }));
}

/** What is left to ask of a set, post by post: the questions that have no answer. */
export function threadsToJudge(setId: Id): (PostThread & { postId: number })[] {
  const comments = judgedComments(setId);
  return postTexts(setId).flatMap(({ postId, text }) => {
    const { chosen, context } = comments.get(postId) ?? { chosen: [], context: [] };
    const asked = new Map<number, CommentQuestion[]>();
    for (const c of chosen) {
      const standing = standingOf(c, hasText(text));
      if (standing !== 'open' && standing !== 'without') continue;
      asked.set(c.msgId, questionsOf(hasText(text)).filter((q) => c[q] === undefined || c[q] === null));
    }
    if (asked.size === 0) return [];
    const sent = [...chosen, ...context].map((c) => ({ msgId: c.msgId, text: c.words, replyTo: c.replyTo, sender: c.sender }));
    return [{ postId, postText: hasText(text) ? text : '', comments: sent, asked }];
  });
}

/** The answers of one request. An answer that is there is never replaced. */
export function saveAnswers(setId: Id, postId: number, answers: ReadAnswer[], model: string, wording: number): void {
  inTransaction(() => {
    const save = getDb().prepare(
      `INSERT INTO comment_answers (set_id, post_id, msg_id, question, answer, model, wording) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (set_id, post_id, msg_id, question) DO UPDATE SET answer = excluded.answer, model = excluded.model, wording = excluded.wording
       WHERE comment_answers.answer IS NULL`,
    );
    for (const a of answers) save.run(setId, postId, a.msgId, a.question, a.answer ? JSON.stringify(a.answer) : null, model, wording);
  });
}

/** The ids of the comments of one post that stand behind one of its numbers. */
export function commentsBehind(comments: StoredComment[], show: ShownBy, rules: CountingRules): number[] {
  return comments
    .filter((c) => {
      const standing = standingOf(c, rules.postHasText);
      if (standing !== 'judged' && standing !== 'without') return false;
      if (show === 'without') return standing === 'without';
      if (show === 'hostile') return typeof c.hostile === 'number' && c.hostile >= rules.hostileFrom;
      return countedStance(c, rules) === show;
    })
    .map((c) => c.msgId);
}
