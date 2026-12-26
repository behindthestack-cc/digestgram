// What a question that reads comments records about them (#125): the set, how it was chosen, its
// numbers for the posts that are asked, and the limits and wording of its requests.

import { commentTotals, readableSet, setComments } from '../db/commentEntries.js';
import { sidesByPost } from './sides.js';
import { listPosts } from '../db/selectionPosts.js';
import { ENTRY_COMMENT_CHARS, ENTRY_COMMENTS, PART_COMMENTS } from '../readers/limits.js';
import { COMMENT_RECONCILER_WORDING } from '../reconciler/commentPrompt.js';
import type { CommentsAsked } from '../snapshot.js';
import type { OnlyPosts } from '../../shared/madeFrom.js';
import { withComments } from './posts.js';
import { readerPosts, type ReaderPost } from '../readers/split.js';
import type { Id } from '../../shared/types.js';
import { COMMENT_READER_WORDING } from './commentPrompt.js';

export const NO_SUCH_SET = 'That comment set doesn’t exist any more, isn’t finished or isn’t of this selection.';

/** Undefined when the set can't be read for this selection. `loaded` are its surviving posts, where the caller has them. */
export function commentsAsked(setId: Id, selectionId: Id, only?: OnlyPosts, onlyPosts?: boolean, loaded?: ReaderPost[]): CommentsAsked | undefined {
  const set = readableSet(setId, selectionId);
  if (!set) return undefined;
  const cited = only && new Set(only.posts);
  const offered = (loaded ?? readerPosts(listPosts(selectionId, { stage: 'jev' }))).filter((p) => !cited || cited.has(p.postId));
  const asked = onlyPosts ? withComments(setId, offered) : offered;
  const posts = asked.map((p) => p.postId);
  const comments = setComments(setId);
  const totals = commentTotals(setId);
  const chosen = posts.map((id) => (comments.get(id) ?? []).filter((c) => !c.context));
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
    exist: sum(posts.map((id) => totals.get(id) ?? 0)),
    // A post that the fetch wasn't made for has a number nobody asked for.
    existOpen: posts.some((id) => (totals.get(id) ?? null) === null),
    postsWithComments: read.filter((n) => n > 0).length,
    sidesByPost: sidesByPost(setId, set.settings, asked),
    ...(posts.length < offered.length ? { only: { posts, of: offered.length } } : {}),
    entryComments: ENTRY_COMMENTS,
    entryCommentChars: ENTRY_COMMENT_CHARS,
    partComments: PART_COMMENTS,
    wording: COMMENT_READER_WORDING,
    reconcilerWording: COMMENT_RECONCILER_WORDING,
  };
}
