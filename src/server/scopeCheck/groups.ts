// The three groups of a selection's posts. A post is in exactly one: selected (kept), left out (past
// the prefilter and not kept, one without an answer from Jev among them), and not sampled (dropped by
// the prefilter; near-duplicates and posts without text whatever their verdict).

import type { GroupablePost } from '../db/scopeChecks.js';
import type { NotSampled } from '../../shared/scopeCheck.js';

export interface Groups {
  selected: GroupablePost[];
  leftOut: GroupablePost[];
  notSampled: NotSampled;
}

const DUPLICATES = ['duplicate', 'near_duplicate'];

export function groupsOf(posts: GroupablePost[]): Groups {
  const selected: GroupablePost[] = [];
  const leftOut: GroupablePost[] = [];
  const notSampled: NotSampled = { total: 0, nearDuplicates: 0, noText: 0, other: 0 };
  for (const post of posts) {
    const reason = post.prefilterReason ?? '';
    const why = DUPLICATES.includes(reason) ? 'nearDuplicates' : reason === 'no_text' || post.text.trim() === '' ? 'noText' : post.prefilter === 'drop' ? 'other' : null;
    if (why) {
      notSampled.total++;
      notSampled[why]++;
    } else if (post.jev?.keep === true) selected.push(post);
    else leftOut.push(post);
  }
  return { selected, leftOut, notSampled };
}
