// Splitting the posts of a selection into the parts that readers read: plain code, a function of the
// posts and the limits alone, so that reading again, or estimating, gives the same parts (#104).

import { formatUtc } from '../util.js';
import type { PostRecord } from '../../shared/types.js';

/** A post as a reader gets it. `postId` is stored; `number` in a request is the post's place in its part. */
export interface ReaderPost {
  postId: number;
  channelTgId: string;
  msgId: number;
  /** The channel's title. */
  channel: string;
  /** Unix seconds. */
  date: number;
  /** The stored text, never cut. */
  text: string;
}

/** Stored posts as the readers get them. */
export const readerPosts = (posts: PostRecord[]): ReaderPost[] =>
  posts.map((p) => ({
    postId: p.id!,
    channelTgId: p.channelTgId,
    msgId: p.msgId,
    channel: p.channelTitle ?? p.channelTgId,
    date: p.date,
    text: p.text,
  }));

export interface PartLimits {
  /** Characters of the posts of one part, counted as they are sent. */
  partChars: number;
  /** The most posts of one part: each post can cause output, which has a limit too. */
  partPosts: number;
}

/** A post as it stands in a request. */
export const postEntry = (post: ReaderPost, number: number) => ({
  post: number,
  channel: post.channel,
  date: formatUtc(new Date(post.date * 1000)),
  text: post.text,
});

/** The length a post counts with: as it is sent, with its frame and the comma after it. */
export const sentLength = (post: ReaderPost): number => JSON.stringify(postEntry(post, 100)).length + 1;

const byChannelAndDate = (a: ReaderPost, b: ReaderPost): number =>
  (a.channelTgId < b.channelTgId ? -1 : a.channelTgId > b.channelTgId ? 1 : 0) || a.date - b.date || a.msgId - b.msgId || a.postId - b.postId;

/** The posts in parts, ordered by channel and date. A post longer than a part gets one of its own. */
export function splitParts(posts: ReaderPost[], { partChars, partPosts }: PartLimits): ReaderPost[][] {
  const parts: ReaderPost[][] = [];
  let part: ReaderPost[] = [];
  let chars = 0;
  for (const post of [...posts].sort(byChannelAndDate)) {
    const length = sentLength(post);
    if (part.length > 0 && (chars + length > partChars || part.length >= partPosts)) {
      parts.push(part);
      part = [];
      chars = 0;
    }
    part.push(post);
    chars += length;
  }
  if (part.length > 0) parts.push(part);
  return parts;
}

/** Where to halve the posts `from` to `to` of a part: after the post with which the first half holds half of the characters. */
export function halfway(part: ReaderPost[], { from, to }: { from: number; to: number }): number {
  const lengths = part.slice(from, to).map(sentLength);
  const half = lengths.reduce((a, b) => a + b, 0) / 2;
  let sum = 0;
  const at = lengths.findIndex((length) => (sum += length) >= half);
  return from + Math.min(at + 1, lengths.length - 1);
}
