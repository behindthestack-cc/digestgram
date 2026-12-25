// The posts of a check found to match, which every way out works from (#149): how each was found and
// how many posts it stands for. What is stored of a check today is Jev's answers; the verdict of the
// second reader (#147) belongs in here, and nowhere else.

import { checkPosts, type CheckRecord } from '../db/scopeChecks.js';
import { isMatch } from '../../shared/scopeCheck.js';

export interface FoundPost {
  postId: number;
  group: 'selected' | 'left_out';
  how: 'draw' | 'search';
  /** A post of the random draw stands for the posts of its group over those drawn and answered; one of the search for itself. */
  stands: number;
}

export function foundPosts(check: Pick<CheckRecord, 'id' | 'groups'>): FoundPost[] {
  const answered = checkPosts(check.id).filter((r) => r.probability !== null);
  return (['selected', 'left_out'] as const).flatMap((group) => {
    const rows = answered.filter((r) => r.stratum === group);
    const drawn = rows.filter((r) => r.place !== null).length;
    const posts = group === 'selected' ? check.groups.selected : check.groups.leftOut;
    const each = drawn > 0 ? Math.max(1, posts / drawn) : 1;
    return rows
      .filter((r) => isMatch(r.probability!))
      .map((r) => ({ postId: r.postId, group, ...(r.place === null ? { how: 'search' as const, stands: 1 } : { how: 'draw' as const, stands: each }) }));
  });
}

export const foundLeftOut = (check: Pick<CheckRecord, 'id' | 'groups'>): FoundPost[] => foundPosts(check).filter((f) => f.group === 'left_out');
