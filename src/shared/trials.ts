// A trial of a question on a few posts (#110): what the server and the pages share.

import type { Column, FindingView } from './questions.js';
import type { Id } from './types.js';

/** How many posts a trial reads; a selection with fewer is read whole. */
export const TRIAL_POSTS = 20;

/** The largest number a draw can have. */
export const MAX_DRAW = 1_000_000_000;

export type TrialStatus = 'running' | 'done' | 'cancelled' | 'failed';

/** A drawn post that was read and gave no finding, as it is stored. */
export interface TrialPost {
  postId: number;
  channelId: string;
  channel: string;
  /** Unix seconds. */
  date: number;
  text: string;
  url: string | null;
  /** The names of its origins, where posts have one (#162). */
  origins?: string[];
}

/** A trial with its result. Its posts are read only in part while it runs, or when a part failed. */
export interface TrialView {
  id: Id;
  runId: Id;
  status: TrialStatus;
  /** Why it failed; null otherwise. */
  error: string | null;
  /** The number the posts were drawn with, and the number that draws others. */
  draw: number;
  others: number;
  selectionPosts: number;
  /** How many posts were drawn, how many were read, and how many of those gave findings. */
  posts: number;
  postsRead: number;
  postsWithFindings: number;
  columns: Column[];
  /** The names of the origins, only where the posts have one (#162). */
  origins?: string[];
  findings: FindingView[];
  /** The posts that were read and gave no finding. */
  silent: TrialPost[];
  /** The posts that weren't read, by why. While it runs, only those of parts that failed. */
  unread: { posts: number; why: string }[];
  costUsd: number;
  subscriptionTokens?: number;
  /** Where comments are read too: how many so far. */
  comments?: { read: number };
}
