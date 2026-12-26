// Which posts a trial reads: a function of the selection's posts and a number, and of nothing else,
// so that a number gives the same posts again, also on another machine and after a restart (#110).

import { createHash } from 'node:crypto';
import type { ReaderPost } from '../readers/split.js';
import { atOnce, each, type Turns } from '../readers/turns.js';
import { mixByOrigin } from '../scopeCheck/mix.js';
import { MAX_DRAW, TRIAL_POSTS } from '../../shared/trials.js';

/**
 * A number names a round, which orders the posts, and a window of 20 in that order. The windows of
 * one round share no post, so that the next one has 20 others; with fewer than 40 posts there are two,
 * and the second starts again at the front.
 */
const windows = (posts: number): number => (posts <= TRIAL_POSTS ? 1 : Math.max(2, Math.floor(posts / TRIAL_POSTS)));

/** The number of 20 others of a selection with `posts` posts; after the last window of a round, its first. Always one that can be sent. */
export function otherDraw(posts: number, number: number): number {
  const all = windows(posts);
  const window = number % all;
  const next = number - window + ((window + 1) % all);
  if (next <= MAX_DRAW) return next;
  return window > 0 ? number - window : 0;
}

/** `originsOf` is given of a combined selection (#162): each window then holds its origins in proportion. */
export const drawPosts = (...of: Parameters<typeof drawing>): ReaderPost[] => atOnce(drawing(...of));

export function* drawing(posts: ReaderPost[], number: number, originsOf?: (post: ReaderPost) => string | undefined): Turns<ReaderPost[]> {
  if (posts.length <= TRIAL_POSTS) return posts;
  const all = windows(posts.length);
  const round = Math.floor(number / all);
  const ordered = (yield* each(posts, (post) => ({ post, key: createHash('sha256').update(`${round}:${post.channelTgId}:${post.msgId}`).digest('hex') })))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map(({ post }) => post);
  const drawn = originsOf ? mixByOrigin(ordered, originsOf) : ordered;
  const start = (number % all) * TRIAL_POSTS;
  return Array.from({ length: TRIAL_POSTS }, (_, i) => drawn[(start + i) % drawn.length]!);
}
