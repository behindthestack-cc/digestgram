// What a fetch would take, counted with the job's own planner, before anything is asked.

import type { CommentChoice, CommentEstimate } from '../../shared/comments.js';
import type { PostToRead } from '../db/comments.js';
import { planned } from './choose.js';
import { capOf, PAGE, requestsFor } from './plan.js';

/**
 * A thread longer than any that is expected, for a post without a number. Not longer than needed: the
 * planner goes through every request of it.
 */
const UNKNOWN = 100_000;

export function estimate(kept: PostToRead[], choice: CommentChoice, perSecond: number): CommentEstimate {
  const byId = new Map(kept.map((p) => [p.postId, p]));
  const posts = planned(kept, choice).map((p) => ({ ...p, post: byId.get(p.postId)! }));
  const asked = posts.filter((p) => p.state === 'not_reached');
  // A post whose channel has no public name is listed and needs no request.
  const readable = asked.filter((p) => p.post.username);
  const known = readable.filter((p) => p.number !== null);
  const unknown = readable.filter((p) => p.number === null);
  // A channel is found once, when the first of its posts is asked about or read.
  const channels = new Set(unknown.map((p) => p.post.channelTgId));
  let remaining = choice.total;
  let read = known.map((p) => {
    if (remaining <= 0) return { requests: 0, comments: 0 };
    const limits = { perPost: choice.perPost, share: choice.share, remaining };
    channels.add(p.post.channelTgId);
    const comments = Math.min(p.number!, capOf(p.number!, limits));
    remaining -= comments;
    return { requests: requestsFor(choice.choose, p.number!, limits).length, comments };
  });
  if (unknown.length > 0) read = [...read, ...atMostOf(unknown.length, choice)];
  let count = posts.length;
  // Without every number it isn't known which posts have the most, so the dearest ones stand for them.
  if (choice.posts === 'most' && asked.some((p) => p.number === null)) {
    count = Math.min(posts.length, choice.most!);
    read = read.sort((a, b) => b.requests - a.requests || b.comments - a.comments).slice(0, count);
  }
  const requests = channels.size + unknown.length + read.reduce((sum, p) => sum + p.requests, 0);
  return {
    posts: count,
    requests,
    seconds: Math.ceil(requests / Math.max(0.1, perSecond)),
    comments: Math.min(choice.total, read.reduce((sum, p) => sum + p.comments, 0)),
    atMost: asked.some((p) => p.number === null),
  };
}

/**
 * What posts without a number take at most. They may have more comments than the known ones and be
 * read before them, so they get the whole limit. More than one request goes only to a thread of more
 * than a page, and each of those uses up some of the limit, so only so many can be that long.
 */
function atMostOf(posts: number, { choose, perPost, share, total }: CommentChoice): { requests: number; comments: number }[] {
  const long = Math.ceil(total / capOf(PAGE + 1, { perPost, share, remaining: total }));
  const requests = requestsFor(choose, UNKNOWN, { perPost, share: null, remaining: total }).length;
  return Array.from({ length: posts }, (_, i) => ({ requests: i < long ? requests : 1, comments: Math.min(perPost, total) }));
}
