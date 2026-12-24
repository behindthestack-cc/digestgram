// Who wrote much of a set's comments, as numbers only (#123). The commenters' rows are told apart
// here and nothing about them leaves.

import { fewAccounts, type FewAccounts } from '../../shared/commentAccounts.js';
import type { CommentSetView } from '../../shared/comments.js';
import type { Id } from '../../shared/types.js';
import { getDb, type Row } from '../sqlite.js';

/** Of the chosen comments by commenters: under each post, and in the set, where one account counts across posts. */
export function accountsOfSet(setId: Id): { posts: Map<number, FewAccounts | null>; set: CommentSetView['fewAccounts'] } {
  const rows = getDb()
    .prepare(
      `SELECT post_id, commenter_id, count(*) AS n FROM comments
       WHERE set_id = ? AND context = 0 AND sender = 'commenter' GROUP BY post_id, commenter_id`,
    )
    .all(setId) as Row[];
  const byPost = new Map<number, number[]>();
  const inSet = new Map<number, number>();
  for (const r of rows) {
    const post = Number(r.post_id);
    const n = Number(r.n);
    if (!byPost.has(post)) byPost.set(post, []);
    byPost.get(post)!.push(n);
    inSet.set(Number(r.commenter_id), (inSet.get(Number(r.commenter_id)) ?? 0) + n);
  }
  const whole = fewAccounts([...inSet.values()]);
  return {
    posts: new Map([...byPost].map(([post, counts]) => [post, fewAccounts(counts)])),
    set: whole && { accounts: whole.top.length, wrote: whole.wrote, of: whole.of },
  };
}
