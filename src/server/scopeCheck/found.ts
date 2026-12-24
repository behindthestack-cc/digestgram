// The left-out posts found to match, which every way out works from (#149): how each was found and
// how many posts it stands for. What is stored of a check today is Jev's answers; the verdict of the
// second reader (#147) belongs in here, and nowhere else.

import { checkPosts, type CheckRecord } from '../db/scopeChecks.js';
import { isMatch } from '../../shared/scopeCheck.js';

export interface FoundPost {
  postId: number;
  how: 'draw' | 'search';
  /** A post of the random draw stands for the posts of the group over those drawn and answered; one of the search for itself. */
  stands: number;
}

export function foundLeftOut(check: Pick<CheckRecord, 'id' | 'groups'>): FoundPost[] {
  const rows = checkPosts(check.id).filter((r) => r.stratum === 'left_out' && r.probability !== null);
  const drawn = rows.filter((r) => r.place !== null).length;
  const each = drawn > 0 ? Math.max(1, check.groups.leftOut / drawn) : 1;
  return rows
    .filter((r) => isMatch(r.probability!))
    .map((r) => (r.place === null ? { postId: r.postId, how: 'search' as const, stands: 1 } : { postId: r.postId, how: 'draw' as const, stands: each }));
}
