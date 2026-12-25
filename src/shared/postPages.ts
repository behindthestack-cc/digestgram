// A page of the posts of a selection or of a collection, and the filters and counts of it.

import type { CommentCount, Reactions } from './postCounts.js';
import type { Id, JevVerdict } from './types.js';
import type { SideVerdict } from './combine.js';
import type { OriginCount, OriginRepeats } from './origin.js';

/** Where a selection left a post. Each post of the collection is in exactly one of these. */
export const POST_STAGES = ['dropped_prefilter', 'no_answer', 'dropped_jev', 'kept'] as const;
export type PostStage = (typeof POST_STAGES)[number];

/** What the pages call each stage. */
export const STAGE_WORDS: Record<PostStage, string> = {
  dropped_prefilter: 'Dropped by the prefilter',
  no_answer: 'Without an answer',
  dropped_jev: 'Dropped by Jev',
  kept: 'Kept',
};

/** The two groups of a selection chosen from findings (#113). */
export const CHOSEN_STAGE_WORDS = { kept: 'Chosen from findings', dropped_jev: 'Not among the chosen findings' } as const;

/** The two groups of a combined selection (#160): nothing judged the posts again. */
export const COMBINED_STAGE_WORDS = { kept: 'In the combination', dropped_jev: 'Not in the combination' } as const;

/** The two groups of a selection made of a group of two collections compared (#163). */
export const CHANGES_STAGE_WORDS = { kept: 'In the group', dropped_jev: 'Not in the group' } as const;

/** A selection whose posts were not judged: chosen from findings (#113), combined (#160) or a group of a comparison (#163). */
export type Unjudged = boolean | 'combined' | 'changes';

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
  /** What was typed into the search field. */
  q?: string;
  /** The place of an origin, or `none` (#162): of a combined selection or a merged collection. */
  origin?: string;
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

/** What became of some posts: how many are at each stage or in each group, and for which reasons they were left out. */
export interface PostOutcomes {
  /** Only of a selection; else null. */
  stages: StageCounts | null;
  /** Only of two selections compared. */
  groups?: GroupCounts;
  reasons: { reason: string; count: number }[];
}

/**
 * How many posts each choice of a filter would give. Every count takes the whole filter except the
 * one for its own dimension, so that the other choices stay visible: `stages` ignores `stage`,
 * `groups` ignores `group`, `reasons` ignores `reason`, `channels` ignores `channel`.
 */
export interface FilterCounts extends PostOutcomes {
  channels: { tgId: string; title: string; count: number }[];
  /** Only where posts have an origin (#162). A post counts under each of its origins. */
  origins?: OriginCount[];
  /** Of a selection of a merged collection only (#162). */
  originRepeats?: OriginRepeats;
  /**
   * All posts that match the search, the channel and the dates, whatever stage, group and reason are
   * chosen. Null without a search, and for a collection.
   */
  matching: PostOutcomes | null;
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
  /** Of a post of a merged collection: the parts that had it (#159). */
  origins?: string[];
  /** Of a post of a combined selection (#160): what each of the two said of it. `origins` are then those that kept it. */
  sides?: SideVerdict[];
  /** Of such a post in a merged collection: the parts that had it. */
  parts?: string[];
  /** Of such a post: the texts that were read of it differ. */
  edited?: true;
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
  counts: FilterCounts;
}

/** What a list of posts is of: a selection, two selections of one collection, or a collection without verdicts. */
export type PostScope = { selectionId: Id } | { compare: [Id, Id] } | { collectionId: Id; /** Only these of its posts, by row: a group of two collections compared (#163). */ only?: number[] };
