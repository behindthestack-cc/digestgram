// The scope check (#145): what the server and the pages share. No model decides on a result: it is
// worked out from numbers.

import type { ScopeExample, SearchView } from './scopeSearch.js';

/** A post matches when Jev's probability is at least this. */
export const MATCHES_FROM = 0.5;
export const isMatch = (probability: number): boolean => probability >= MATCHES_FROM;

export type ScopeResult = 'fits' | 'may_miss' | 'other' | 'too_little';

/** The borders between the results; #148 makes them settings of a project. */
export interface ScopeLimits {
  /** The selection has at least this share of the matching posts: the question fits. */
  fitsShare: number;
  /** At least this share: it may miss some. Less: made for something else. */
  mayMissShare: number;
  /** Fewer matching posts than this in the whole collection: too little. */
  tooLittle: number;
}

export const DEFAULT_LIMITS: ScopeLimits = { fitsShare: 0.8, mayMissShare: 0.5, tooLittle: 20 };

/** How many posts of each group are asked when nothing else is asked for. */
export const DEFAULT_SIZES = { selected: 300, leftOut: 1200 };
export const MAX_SAMPLE = 100_000;

/** The longest question for the posts that can be sent. */
export const MAX_POST_QUESTION = 12_000;
/** What a check costs at most unless the user asks for a larger one. */
export const CHECK_LIMIT_USD = 0.03;

export type ScopeStatus = 'running' | 'done' | 'failed' | 'cancelled';
/** Which part of the selection's collection a post is in. */
export type ScopeGroup = 'selected' | 'left_out' | 'not_sampled';

/** The posts that are never drawn: the prefilter dropped them, or there is nothing to read. */
export interface NotSampled {
  total: number;
  nearDuplicates: number;
  noText: number;
  other: number;
}

export interface GroupView {
  /** The posts of the group, the sample asked, the answers and the matching ones. */
  posts: number;
  asked: number;
  answered: number;
  matching: number;
  /** Those of the sample that Jev refused; the range allows that all of them match, or none. */
  refused: number;
  /** N·x/n and the range; `point` null when nothing was answered. */
  point: number | null;
  low: number;
  high: number;
  /** The posts of the group known to match, sample and search together, and whether that is more than the sample allowed for (#146). */
  known?: number;
  missed?: boolean;
}

export interface ScopeMeasurement {
  state: 'measured' | 'not_measured';
  selected: GroupView;
  leftOut: GroupView;
  share: { low: number; high: number; point: number | null } | null;
  /** One result is said; more mean that the check doesn't know. */
  results: ScopeResult[];
}

export interface LargerSample {
  selected: number;
  leftOut: number;
  /** Only asking every left-out post would decide. */
  all: boolean;
  costUsd: number | null;
}

export interface ScopeCheckView {
  id: string;
  runId: string;
  selectionId: string;
  status: ScopeStatus;
  /** Cancelled because a newer question took its place (#148). */
  superseded?: boolean;
  /** Why it failed; null otherwise. */
  error: string | null;
  question: string;
  columns: import('./questions.js').Column[];
  postQuestion: string;
  /** Whether the user changed the sentence that code made. */
  ownQuestion: boolean;
  seed: number;
  model: string;
  wording: number;
  limits: ScopeLimits;
  costUsd: number;
  createdAt: string;
  notSampled: NotSampled;
  /** Smaller than the default, because of the cost. */
  smaller: boolean;
  /** How far it is while it runs. */
  asked: number;
  answered: number;
  measurement: ScopeMeasurement;
  larger: LargerSample | null;
  /** The search words and what they found; null while there are none yet. */
  search: SearchView | null;
  /** Left-out posts that match, the best first; empty until the check is done. */
  examples: ScopeExample[];
}

export interface ScopeEstimate {
  postQuestion: string;
  selected: number;
  leftOut: number;
  posts: number;
  /** Of those, the ones whose answer is there already. */
  reused: number;
  requests: number;
  costUsd: number | null;
  smaller: boolean;
  /** Why it can't be started; null when it can. */
  blocked: string | null;
}

export interface ScopeAskedPost {
  postId: number;
  group: ScopeGroup;
  probability: number | null;
  matches: boolean | null;
  channel: string;
  /** Unix seconds. */
  date: number;
  text: string;
  url: string | null;
}

export interface ScopePostPage {
  total: number;
  posts: ScopeAskedPost[];
}

export const SCOPE_PAGE_SIZE = 50;
