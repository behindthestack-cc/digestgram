// A page of the posts of a selection or of a collection, and the filters and counts of it.

import type { CommentCount, Reactions } from './postCounts.js';
import type { Id, JevVerdict } from './types.js';

/** Where a selection left a post. Each post of the collection is in exactly one of these. */
export const POST_STAGES = ['dropped_prefilter', 'no_answer', 'dropped_jev', 'kept'] as const;
export type PostStage = (typeof POST_STAGES)[number];

/** The page size of a list, and the most one request may ask for. */
export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 200;

/**
 * Where two selections of one collection left a post. Each post is in exactly one. `no_answer` is
 * one that either has no answer for; `both` and `only_…` say which kept it.
 */
export const COMPARE_GROUPS = ['only_first', 'only_second', 'no_answer', 'both', 'neither'] as const;
export type CompareGroup = (typeof COMPARE_GROUPS)[number];

export interface PostFilter {
  /** Only of a selection. */
  stage?: PostStage;
  /** Only of two selections compared. */
  group?: CompareGroup;
  /** A reason code of the prefilter or Jev. Of a selection, or of either of two. */
  reason?: string;
  /** The Telegram id of a channel. */
  channel?: string;
  /** Unix seconds, both inclusive. */
  from?: number;
  to?: number;
}

/** What the posts of the collection are, at each stage. `read` is the sum of the other four. */
export interface StageCounts {
  read: number;
  droppedByPrefilter: number;
  withoutAnswer: number;
  droppedByJev: number;
  kept: number;
}

export const STAGE_COUNT_KEY: Record<PostStage, Exclude<keyof StageCounts, 'read'>> = {
  dropped_prefilter: 'droppedByPrefilter',
  no_answer: 'withoutAnswer',
  dropped_jev: 'droppedByJev',
  kept: 'kept',
};

/** How many posts of the collection are in each group of two selections. `read` is the sum of the other five. */
export interface GroupCounts {
  read: number;
  both: number;
  onlyFirst: number;
  onlySecond: number;
  withoutAnswer: number;
  neither: number;
}

export const GROUP_COUNT_KEY: Record<CompareGroup, Exclude<keyof GroupCounts, 'read'>> = {
  both: 'both',
  only_first: 'onlyFirst',
  only_second: 'onlySecond',
  no_answer: 'withoutAnswer',
  neither: 'neither',
};

/**
 * How many posts each choice of a filter would give. Every count takes the whole filter except the
 * one for its own dimension, so that the other choices stay visible: `stages` ignores `stage`,
 * `reasons` ignores `reason`, `channels` ignores `channel`.
 */
export interface PostCounts {
  /** Null for a collection, which has no verdicts. */
  stages: StageCounts | null;
  /** Only of two selections compared; counted without `group`. */
  groups?: GroupCounts;
  reasons: { reason: string; count: number }[];
  channels: { tgId: string; title: string; count: number }[];
}

export interface PostVerdict {
  stage: PostStage;
  /** The prefilter's or Jev's; null when the post was kept or nothing says why. */
  reason: string | null;
  jev: JevVerdict | null;
}

export interface PagePost {
  channelTgId: string;
  channelTitle: string;
  msgId: number;
  date: number;
  text: string;
  views: number;
  forwards: number;
  isForward: boolean;
  comments: CommentCount;
  reactions: Reactions;
  url: string;
  /** Null in a collection's list, and where two selections are compared. */
  verdict: PostVerdict | null;
  /** Only where two selections are compared. */
  compared?: { group: CompareGroup; first: PostVerdict; second: PostVerdict };
}

export interface PostPage {
  posts: PagePost[];
  /** How many posts match the filter. */
  total: number;
  /** Pass as `after` for the next page; null on the last one. */
  next: string | null;
  counts: PostCounts;
}

/** What a list of posts is of: a selection, two selections of one collection, or a collection without verdicts. */
export type PostScope = { selectionId: Id } | { compare: [Id, Id] } | { collectionId: Id };
