// The posts a question reads: those the selection kept, or of them only the ones its snapshot names
// (#113). Everything that splits, counts or rebuilds asks here.

import { listPosts } from '../db/posts.js';
import { readerPosts, type ReaderPost } from '../readers/split.js';
import { entriesOf } from '../readers/entries.js';
import { withSides } from './sides.js';
import { setComments } from '../db/commentEntries.js';
import type { QuestionSnapshot } from '../snapshot.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id } from '../../shared/types.js';

/** Of these posts, those the snapshot reads. */
export function amongAsked(snapshot: Pick<QuestionSnapshot, 'only'>, posts: ReaderPost[]): ReaderPost[] {
  if (!snapshot.only) return posts;
  const only = new Set(snapshot.only.posts);
  return posts.filter((p) => only.has(p.postId));
}

export const postsAsked = (snapshot: Pick<QuestionSnapshot, 'only'>, selectionId: Id): ReaderPost[] =>
  amongAsked(snapshot, readerPosts(listPosts(selectionId, { stage: 'jev' })));

/** These posts as the readers get them: with comments, each in one entry or several (#125). */
export function entriesFor({ comments, limits }: Pick<QuestionSnapshot, 'comments' | 'limits'>, posts: ReaderPost[]): ReaderPost[] {
  if (!comments) return posts;
  const stored = setComments(comments.setId);
  const entries = entriesOf(posts, stored, {
    partChars: valueOf(limits.partChars)!,
    entryComments: comments.entryComments,
    entryCommentChars: comments.entryCommentChars,
  });
  return comments.sidesByPost ? withSides(entries, stored, comments.sidesByPost) : entries;
}
