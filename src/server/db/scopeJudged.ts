// What a person says of the left-out posts of a check (#167). An answer is about a post and a
// question: every check of the pair that holds the post has the same one.

import { getDb, type Row } from '../sqlite.js';
import type { Id } from '../../shared/types.js';

const PAIR = `SELECT c.id FROM scope_checks c JOIN scope_checks own ON own.selection_id = c.selection_id AND own.pair_key = c.pair_key WHERE own.id = ?`;

/** Null takes the answer back. Returns the checks it changed. */
export function saveJudged(checkId: Id, postId: number, matters: boolean | null): Id[] {
  const changed = getDb()
    .prepare(`UPDATE scope_check_posts SET judged = ? WHERE post_id = ? AND check_id IN (${PAIR}) RETURNING check_id`)
    .all(matters === null ? null : Number(matters), postId, checkId) as Row[];
  return changed.map((r) => r.check_id as Id);
}

/** A later check of the pair takes over what was answered for the posts it holds. */
export function carryJudged(checkId: Id): void {
  getDb()
    .prepare(
      `UPDATE scope_check_posts AS v SET judged = (SELECT o.judged FROM scope_check_posts o WHERE o.post_id = v.post_id AND o.judged IS NOT NULL AND o.check_id IN (${PAIR}) LIMIT 1)
       WHERE v.check_id = ? AND v.judged IS NULL`,
    )
    .run(checkId, checkId);
}

/** Whether a check of this selection has an answer of a person. */
export const hasJudged = (selectionId: Id): boolean =>
  getDb().prepare('SELECT 1 FROM scope_checks c JOIN scope_check_posts v ON v.check_id = c.id WHERE c.selection_id = ? AND v.judged IS NOT NULL LIMIT 1').get(selectionId) !== undefined;
