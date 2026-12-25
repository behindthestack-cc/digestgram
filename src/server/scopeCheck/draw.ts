// The random order a scope check takes its samples from: made from the stored seed, the group and the
// post and from nothing else, as a trial's draw is (questions/draw.ts). The sample is its first posts,
// so a larger sample with the same seed holds the smaller one.

import { hash } from 'node:crypto';

export type SampledGroup = 'selected' | 'left_out';

export interface Drawable {
  postId: number;
  channelTgId: string;
  msgId: number;
}

/** Where a post stands in the draw: smaller comes first. */
export const drawKey = (seed: number, group: SampledGroup | 'search' | 'piece', post: Pick<Drawable, 'channelTgId' | 'msgId'>): string =>
  hash('sha256', `${seed}:${group}:${post.channelTgId}:${post.msgId}`);

/** Draws of the lists that are kept in memory: a pause in typing asks for the same ones again. */
const drawn = new WeakMap<Drawable[], Map<string, unknown[]>>();

export function drawOrder<T extends Drawable>(posts: T[], seed: number, group: SampledGroup | 'search' | 'piece'): T[] {
  const of = drawn.get(posts) ?? new Map<string, unknown[]>();
  drawn.set(posts, of);
  const name = `${seed}:${group}`;
  let order = of.get(name) as T[] | undefined;
  if (!order) {
    order = posts
      .map((post) => ({ post, key: drawKey(seed, group, post) }))
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.post.postId - b.post.postId))
      .map(({ post }) => post);
    of.set(name, order);
  }
  return order;
}
