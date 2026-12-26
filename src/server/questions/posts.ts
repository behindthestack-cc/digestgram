// The posts a question reads: those the selection kept, or of them only the ones its snapshot names,
// because a result cites them (#113), because they have the comments (#125), or both. Everything that
// splits, counts or rebuilds asks here.

import { listPosts } from '../db/selectionPosts.js';
import { readerPosts, type ReaderPost } from '../readers/split.js';
import { entriesOf } from '../readers/entries.js';
import { withSides } from './sides.js';
import { withOrigins } from './origins.js';
import { setComments } from '../db/commentEntries.js';
import { takenPosts } from '../db/takenOver.js';
import type { QuestionSnapshot } from '../snapshot.js';
import { namesTold } from '../snapshotOrigins.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id } from '../../shared/types.js';

/** Of these posts, those the snapshot reads. */
export function amongAsked(snapshot: Narrowing, posts: ReaderPost[]): ReaderPost[] {
  return [snapshot.only?.posts, snapshot.comments?.only?.posts].reduce((left, ids) => (ids ? among(ids, left) : left), posts);
}

type Narrowing = Pick<QuestionSnapshot, 'only' | 'comments'>;

function among<T extends { postId: number }>(ids: number[], posts: T[]): T[] {
  const of = new Set(ids);
  return posts.filter((p) => of.has(p.postId));
}

/** Of these posts, those with a chosen comment with words in the set: what "only the posts with these comments" reads. */
export function withComments<T extends { postId: number }>(setId: Id, posts: T[]): T[] {
  const comments = setComments(setId);
  return posts.filter((p) => comments.get(p.postId)?.some((c) => !c.context && c.text.trim()));
}

/** With `analysisId`, without the posts whose findings that analysis took over (#161): no reader is asked about them. */
export function postsAsked(snapshot: Narrowing, selectionId: Id, analysisId?: Id): ReaderPost[] {
  const posts = withOrigins(selectionId, amongAsked(snapshot, readerPosts(listPosts(selectionId, { stage: 'jev' }))));
  const taken = analysisId ? takenPosts(analysisId) : null;
  return taken?.size ? posts.filter((p) => !taken.has(p.postId)) : posts;
}

/** These posts as the readers get them: with comments, each in one entry or several (#125). */
export function entriesFor({ comments, limits, origins }: Pick<QuestionSnapshot, 'comments' | 'limits' | 'origins'>, all: ReaderPost[]): ReaderPost[] {
  // An origin goes to a model only where the snapshot says so.
  const posts = namesTold(origins).length > 0 ? all : all.map(({ origin: _, ...post }) => post);
  if (!comments) return posts;
  const stored = setComments(comments.setId);
  const entries = entriesOf(posts, stored, {
    partChars: valueOf(limits.partChars)!,
    entryComments: comments.entryComments,
    entryCommentChars: comments.entryCommentChars,
  });
  return comments.sidesByPost ? withSides(entries, stored, comments.sidesByPost) : entries;
}
