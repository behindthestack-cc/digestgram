// Splitting the posts of a selection into the parts that readers read: plain code, a function of the
// posts and the limits alone, so that reading again, or estimating, gives the same parts (#104).

import { formatUtc } from '../util.js';
import type { PostRecord } from '../../shared/types.js';
import type { Side } from '../../shared/commentSide.js';
import { atOnce, type Turns } from './turns.js';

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
  /** Where the posts have an origin (#162): its names. */
  origin?: string[];
  /** Of an entry with comments (readers/entries.ts): some of the post's comments, in the order they were written. */
  comments?: EntryComment[];
  /** A further entry of the same post: the post stands in it again. */
  repeated?: true;
}

/** A comment as a reader gets it; its number in a request is its place in its entry. */
export interface EntryComment {
  msgId: number;
  date: number;
  /** “commenter 2” within its post, or what else wrote it. */
  by: string;
  text: string;
  /** The number of the comment it answers in this entry, or why that one isn't there. */
  answers?: number | 'not_read' | 'no_words';
  /** Only here to understand an answer: it is asked about in another entry, or not at all. */
  context?: true;
  /** Its side towards the post, which the finding of it gets. Not sent. */
  side?: Side;
  /** Of one for context: it wasn't chosen, so no finding may be of it. Not sent. */
  unchosen?: true;
}

/** Stored posts as the readers get them. */
export const readerPosts = (posts: Pick<PostRecord, 'id' | 'channelTgId' | 'channelTitle' | 'msgId' | 'date' | 'text'>[]): ReaderPost[] =>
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
  /** The most comments of one part that are asked about, for the same reason. */
  partComments?: number;
}

/** A post as it stands in a request. */
export const postEntry = (post: ReaderPost, number: number) => ({
  post: number,
  channel: post.channel,
  ...(post.origin ? { origin: post.origin } : {}),
  date: formatUtc(new Date(post.date * 1000)),
  text: post.text,
  ...(post.repeated ? { read_before: true } : {}),
  ...(post.comments ? { comments: post.comments.map(commentEntry) } : {}),
});

const NOT_THERE = { not_read: 'a comment that wasn’t read', no_words: 'a comment without words' } as const;

const commentEntry = ({ by, date, text, answers, context }: EntryComment, i: number) => ({
  comment: i + 1,
  by,
  date: formatUtc(new Date(date * 1000)),
  ...(context ? { context } : {}),
  ...(answers === undefined ? {} : { answers: typeof answers === 'number' ? answers : NOT_THERE[answers] }),
  text,
});

/** How many comments of an entry are asked about. */
export const askedComments = (post: ReaderPost): number => post.comments?.filter((c) => !c.context).length ?? 0;

/** The length a post counts with: as it is sent, with its frame and the comma after it. */
export const sentLength = (post: ReaderPost): number => JSON.stringify(postEntry(post, 100)).length + 1;

const byChannelAndDate = (a: ReaderPost, b: ReaderPost): number =>
  (a.channelTgId < b.channelTgId ? -1 : a.channelTgId > b.channelTgId ? 1 : 0) || a.date - b.date || a.msgId - b.msgId || a.postId - b.postId;

/** The posts in parts, ordered by channel and date. A post longer than a part gets one of its own. */
export const splitParts = (posts: ReaderPost[], limits: PartLimits): ReaderPost[][] => atOnce(splitting(posts, limits));

export function* splitting(posts: ReaderPost[], { partChars, partPosts, partComments = Infinity }: PartLimits): Turns<ReaderPost[][]> {
  const parts: ReaderPost[][] = [];
  let part: ReaderPost[] = [];
  let chars = 0;
  let comments = 0;
  // The entries of one post stay in their order: sorting keeps it where nothing tells them apart.
  for (const post of [...posts].sort(byChannelAndDate)) {
    const length = sentLength(post);
    const asked = askedComments(post);
    if (part.length > 0 && (chars + length > partChars || part.length >= partPosts || comments + asked > partComments)) {
      parts.push(part);
      part = [];
      chars = 0;
      comments = 0;
    }
    part.push(post);
    chars += length;
    comments += asked;
    yield;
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
