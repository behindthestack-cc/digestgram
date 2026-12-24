// What a question that reads comments records about them (#125): the set, how it was chosen, its
// numbers for the posts that are asked, and the limits and wording of its requests.

import { commentTotals, readableSet, setComments } from '../db/commentEntries.js';
import { listPosts } from '../db/posts.js';
import { ENTRY_COMMENT_CHARS, ENTRY_COMMENTS, PART_COMMENTS } from '../readers/limits.js';
import { COMMENT_RECONCILER_WORDING } from '../reconciler/commentPrompt.js';
import type { CommentsAsked } from '../snapshot.js';
import type { OnlyPosts } from '../../shared/madeFrom.js';
import { withComments } from './posts.js';
import type { Id } from '../../shared/types.js';
import { COMMENT_READER_WORDING } from './commentPrompt.js';

export const NO_SUCH_SET = 'That comment set doesn’t exist any more, isn’t finished or isn’t of this selection.';

/** Undefined when the set can't be read for this selection. */
export function commentsAsked(setId: Id, selectionId: Id, only?: OnlyPosts, onlyPosts?: boolean): CommentsAsked | undefined {
  const set = readableSet(setId, selectionId);
  if (!set) return undefined;
  const cited = only && new Set(only.posts);
  const offered = listPosts(selectionId, { stage: 'jev' })
    .map((p) => p.id!)
    .filter((id) => !cited || cited.has(id));
  const narrowed = onlyPosts ? withComments(setId, offered.map((postId) => ({ postId }))).map((p) => p.postId) : offered;
  const comments = setComments(setId);
  const totals = commentTotals(setId);
  const chosen = narrowed.map((id) => (comments.get(id) ?? []).filter((c) => !c.context));
  const read = chosen.map((list) => list.filter((c) => c.text.trim()).length);
  const sum = (all: number[]) => all.reduce((a, b) => a + b, 0);
  const { choose, share, posts: which, perPost, total } = set.settings;
  return {
    setId,
    fetchedAt: set.fetchedAt,
    way: choose,
    share: share ?? null,
    posts: which,
    perPost,
    total,
    read: sum(read),
    withoutWords: sum(chosen.map((list) => list.length)) - sum(read),
    exist: sum(narrowed.map((id) => totals.get(id) ?? 0)),
    // A post that the fetch wasn't made for has a number nobody asked for.
    existOpen: narrowed.some((id) => (totals.get(id) ?? null) === null),
    postsWithComments: read.filter((n) => n > 0).length,
    ...(narrowed.length < offered.length ? { only: { posts: narrowed, of: offered.length } } : {}),
    entryComments: ENTRY_COMMENTS,
    entryCommentChars: ENTRY_COMMENT_CHARS,
    partComments: PART_COMMENTS,
    wording: COMMENT_READER_WORDING,
    reconcilerWording: COMMENT_RECONCILER_WORDING,
  };
}
