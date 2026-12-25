// The posts of a check a person can judge (#167): the left-out ones the second model calls matching, of
// the sample and of the search. Their order comes from the check's seed and says nothing of how sure a
// model is, and no probability goes with them.

import { hash } from 'node:crypto';
import { askedPosts, type CheckRecord, type PostRow } from '../db/scopeChecks.js';
import { MATCHES_FROM } from '../../shared/scopeCheck.js';
import type { JudgedPost } from '../../shared/scopeJudge.js';

/** A post the model didn't call matching stays in the list once it has an answer, so that it can be taken back. */
const listed = (r: Pick<PostRow, 'stratum' | 'reader' | 'judged'>): boolean => r.stratum === 'left_out' && (r.reader === true || r.judged != null);

export const judgedCount = (rows: PostRow[]): number => rows.filter((r) => r.stratum === 'left_out' && r.judged != null).length;

export function toJudge(check: Pick<CheckRecord, 'id' | 'seed'>, rows: PostRow[]): JudgedPost[] {
  const ids = new Set(rows.filter(listed).map((r) => r.postId));
  if (ids.size === 0) return [];
  const key = (postId: number) => hash('sha256', `${check.seed}:judge:${postId}`);
  return askedPosts(check.id, { group: 'left_out' }, MATCHES_FROM, -1, 0)
    .posts.filter((p) => ids.has(p.postId))
    .map(({ postId, channel, date, url, text, judged }) => ({ postId, channel, date, url, text, matters: judged }))
    .sort((a, b) => (key(a.postId) < key(b.postId) ? -1 : 1));
}
