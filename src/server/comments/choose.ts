// Which posts of a selection a fetch reads, and in which order.

import type { CommentChoice } from '../../shared/comments.js';
import type { PlannedPost, PostToRead } from '../db/comments.js';

/**
 * Posts with a number first, the most first; then those of older collections, which have none and are
 * asked anyway; then those that need no request. Equal ones: the newer first, then by row.
 */
const rank = (p: PostToRead): number => {
  if (typeof p.comments === 'number' && p.comments > 0) return 0;
  if (p.comments === null && !p.countsKnown) return 1;
  // A post read with its reactions but without a number is most likely a further part of an album.
  return p.comments === null ? 2 : 3;
};
const inOrder = (a: PostToRead, b: PostToRead) =>
  rank(a) - rank(b) || (rank(a) === 0 ? (b.comments as number) - (a.comments as number) : 0) || b.date - a.date || a.postId - b.postId;

export function planned(kept: PostToRead[], choice: CommentChoice): PlannedPost[] {
  const marked = new Set(choice.marked);
  const ordered = kept.filter((p) => choice.posts !== 'marked' || marked.has(p.postId)).sort(inOrder);
  // Which have the most is only known once every number is: the job cuts the list after asking.
  const cut = choice.posts === 'most' && !ordered.some((p) => rank(p) === 1);
  return (cut ? ordered.slice(0, choice.most) : ordered).map((p) => ({
    postId: p.postId,
    state: rank(p) === 3 ? 'none' : rank(p) === 2 ? 'no_number' : 'not_reached',
    number: p.comments === 'none' ? 0 : p.comments,
  }));
}
