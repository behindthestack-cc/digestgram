// The posts a question reads: those the selection kept, or of them only the ones its snapshot names
// (#113). Everything that splits, counts or rebuilds asks here.

import { listPosts } from '../db/posts.js';
import { readerPosts, type ReaderPost } from '../readers/split.js';
import type { QuestionSnapshot } from '../snapshot.js';
import type { Id } from '../../shared/types.js';

export function postsAsked(snapshot: Pick<QuestionSnapshot, 'only'>, selectionId: Id): ReaderPost[] {
  const posts = listPosts(selectionId, { stage: 'jev' });
  if (!snapshot.only) return readerPosts(posts);
  const only = new Set(snapshot.only.posts);
  return readerPosts(posts.filter((p) => only.has(p.id!)));
}
