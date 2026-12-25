// What one post adds to a request of a check, worked out once for a post that is kept in memory.

import { sentText, type JevSettings } from '../pipeline/jev.js';
import { roughTokens } from '../selections/estimate.js';
import type { GroupablePost } from '../db/scopeChecks.js';
import { buildCheckRequest } from './question.js';

const known = new WeakMap<GroupablePost, { maxChars: number; tokens: number; chars: number }>();

export function postCost(post: GroupablePost, cfg: JevSettings): { tokens: number; chars: number } {
  let cost = known.get(post);
  if (cost?.maxChars !== cfg.maxCharsPerPost) {
    const one = buildCheckRequest([{ key: String(post.postId), channel: post.channel, text: post.text }], '', cfg);
    cost = { maxChars: cfg.maxCharsPerPost, tokens: roughTokens(JSON.stringify(one.state.posts) + JSON.stringify(one.questions)), chars: sentText(post.text, cfg.maxCharsPerPost).length };
    known.set(post, cost);
  }
  return cost;
}
