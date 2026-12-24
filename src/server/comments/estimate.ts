// What a fetch would take, counted with the job's own planner, before anything is asked.

import type { CommentChoice, CommentEstimate } from '../../shared/comments.js';
import type { PostToRead } from '../db/comments.js';
import { planned } from './choose.js';
import { capOf, requestsFor } from './plan.js';

/** A thread longer than any the limits tell apart: what a post without a number can take at most. */
const UNKNOWN = 10_000_000;

export function estimate(kept: PostToRead[], choice: CommentChoice, perSecond: number): CommentEstimate {
  const byId = new Map(kept.map((p) => [p.postId, p]));
  const posts = planned(kept, choice).map((p) => ({ ...p, post: byId.get(p.postId)! }));
  const asked = posts.filter((p) => p.state === 'not_reached');
  const unknown = asked.filter((p) => p.number === null);
  // A channel is found once, when the first of its posts is asked about or read.
  const channels = new Set(unknown.filter((p) => p.post.username).map((p) => p.post.channelTgId));
  let remaining = choice.total;
  let read = asked
    .filter((p) => p.post.username)
    .map((p) => {
      const number = p.number ?? UNKNOWN;
      const limits = { perPost: choice.perPost, share: p.number === null ? null : choice.share, remaining };
      if (remaining <= 0) return { requests: 0, comments: 0 };
      channels.add(p.post.channelTgId);
      const comments = Math.min(number, capOf(number, limits));
      // A post without a number may have few comments and leave the limit to others, at one request each.
      if (p.number !== null) remaining -= comments;
      return { requests: requestsFor(choice.choose, number, limits).length, comments };
    });
  let count = posts.length;
  // Without every number it isn't known which posts have the most, so the dearest ones stand for them.
  if (choice.posts === 'most' && unknown.length > 0) {
    count = Math.min(posts.length, choice.most!);
    read = read.sort((a, b) => b.requests - a.requests || b.comments - a.comments).slice(0, count);
  }
  const requests = channels.size + unknown.filter((p) => p.post.username).length + read.reduce((sum, p) => sum + p.requests, 0);
  return {
    posts: count,
    requests,
    seconds: Math.ceil(requests / Math.max(0.1, perSecond)),
    comments: Math.min(choice.total, read.reduce((sum, p) => sum + p.comments, 0)),
    atMost: unknown.length > 0,
  };
}
