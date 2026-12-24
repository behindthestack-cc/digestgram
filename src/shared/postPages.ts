// A page of the posts of a selection or of a collection, and the filters and counts of it.

import type { CommentCount, Reactions } from './postCounts.js';
import type { Id, JevVerdict } from './types.js';

/** Where a selection left a post. Each post of the collection is in exactly one of these. */
export const POST_STAGES = ['dropped_prefilter', 'no_answer', 'dropped_jev', 'kept'] as const;
export type PostStage = (typeof POST_STAGES)[number];

/** The page size of a list, and the most one request may ask for. */
export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 200;

export interface PostFilter {
  /** Only of a selection. */
  stage?: PostStage;
  /** A reason code of the prefilter or Jev. Only of a selection. */
  reason?: string;
  /** The Telegram id of a channel. */
  channel?: string;
  /** Unix seconds, both inclusive. */
  from?: number;
  to?: number;
  /** What was typed into the search field. */
  q?: string;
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

/** What a selection did with some posts: how many it left at each stage, and for which reason. */
export interface PostOutcomes {
  stages: StageCounts;
  reasons: { reason: string; count: number }[];
}

/**
 * How many posts each choice of a filter would give. Every count takes the whole filter except the
 * one for its own dimension, so that the other choices stay visible: `stages` ignores `stage`,
 * `reasons` ignores `reason`, `channels` ignores `channel`.
 */
export interface PostCounts {
  /** Null for a collection, which has no verdicts. */
  stages: StageCounts | null;
  reasons: { reason: string; count: number }[];
  channels: { tgId: string; title: string; count: number }[];
  /**
   * All posts that match the search, the channel and the dates, whatever stage and reason are chosen.
   * Null without a search, and for a collection.
   */
  matching: PostOutcomes | null;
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
  /** Null in a collection's list. */
  verdict: {
    stage: PostStage;
    /** The prefilter's or Jev's; null when the post was kept or nothing says why. */
    reason: string | null;
    jev: JevVerdict | null;
  } | null;
}

export interface PostPage {
  posts: PagePost[];
  /** How many posts match the filter. */
  total: number;
  /** Pass as `after` for the next page; null on the last one. */
  next: string | null;
  counts: PostCounts;
}

/** What a list of posts is of: one selection, or a collection without the verdicts of any. */
export type PostScope = { selectionId: Id } | { collectionId: Id };
