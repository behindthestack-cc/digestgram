// The scope check (#145): what the server and the pages share. No model decides on a result: it is
// worked out from numbers.

import type { Column } from './questions.js';
import type { JudgedPost } from './scopeJudge.js';
import type { CheckAbout } from './wayOut.js';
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

/** What the second model did in a check (#147). */
export interface ScopeReading {
  model: string;
  /** The posts it read, and those it was to read; fewer of the first when requests failed. */
  read: number;
  planned: number;
  /** It is switched off, it couldn't be asked, or it answered some requests and then couldn't be asked. */
  note: 'off' | 'failed' | 'stopped' | null;
  /** What the check's limit leaves for reading the rest, in USD. */
  leftUsd?: number;
  /** The same in posts, where the second model is on the Claude subscription. */
  leftPosts?: number;
  /** Why a request of it failed, where one did. */
  why?: string;
  /** Fewer than it would have read, because of the cost, or of the limit in posts on the Claude subscription. */
  limited: boolean;
  /** False when its price isn't known, so that only a few were read. */
  costKnown: boolean;
  /** Of the sample's posts that Jev called under 5%: how many there are and how many it looked at. */
  underPosts: number;
  underRead: number;
}

/** Whether the same start makes the check again: the second model couldn't be asked, or stopped with something left to spend. */
export const madeAgain = (reading: Pick<ScopeReading, 'note' | 'leftUsd' | 'leftPosts'> | null): boolean =>
  reading?.note === 'failed' || (reading?.note === 'stopped' && (reading.leftPosts ?? reading.leftUsd ?? 0) > 0);

export interface ScopeMeasurement {
  state: 'measured' | 'not_measured';
  /** The posts of the samples that a second model read; absent or 0 where the numbers rest on Jev alone. */
  read?: number;
  selected: GroupView;
  leftOut: GroupView;
  share: { low: number; high: number; point: number | null } | null;
  /** One result is said; more mean that the check doesn't know. */
  results: ScopeResult[];
  /** The left-out posts a person judged (#167); absent where there are none. */
  judged?: number;
}

export interface LargerSample {
  selected: number;
  leftOut: number;
  /** Only asking every left-out post would decide. */
  all: boolean;
  costUsd: number | null;
  tokens?: number;
  /** How many posts the second model reads at most, where posts are what limits it: on the Claude subscription. */
  readsUpTo?: number;
}

/** A selected post of both origins counts under each; the left-out posts are of none. */
export interface OriginSamples {
  names: string[];
  selected: number[];
  both: number;
  leftOut: number;
}

export interface ScopeCheckView {
  id: string;
  runId: string;
  selectionId: string;
  status: ScopeStatus;
  /** A question of the user's, or the selection's own criteria, which a digest's check is of (#148). */
  about: CheckAbout;
  /** Why it failed; null otherwise. */
  error: string | null;
  question: string;
  columns: Column[];
  postQuestion: string;
  /** Whether the user changed the sentence that code made. */
  ownQuestion: boolean;
  seed: number;
  model: string;
  wording: number;
  limits: ScopeLimits;
  costUsd: number;
  subscriptionTokens?: number;
  createdAt: string;
  notSampled: NotSampled;
  /** Of a combined selection (#162): how the drawn samples divide among its origins. */
  origins?: OriginSamples;
  /** Smaller than the default, because of the cost. */
  smaller: boolean;
  /** How far it is while it runs. */
  asked: number;
  answered: number;
  measurement: ScopeMeasurement;
  larger: LargerSample | null;
  /** The check isn’t sure, and the second model’s mistakes would keep it so if it read every post (#151). */
  moreWontSettle?: boolean;
  /** The search words and what they found; null while there are none yet. */
  search: SearchView | null;
  /** What the second model did; null before it starts. */
  reading: ScopeReading | null;
  /** Left-out posts that match, the best first; empty until the check is done. */
  examples: ScopeExample[];
  /** The left-out posts a person can judge (#167), once the check is done. */
  toJudge?: JudgedPost[];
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
  /** How many posts the second model reads at most afterwards; 0 when none does. `costUsd` includes it. */
  readsUpTo: number;
  /** Expected on the Claude subscription, which `costUsd` doesn't cover; absent where nothing is asked there. */
  tokens?: number;
}

export interface ScopeAskedPost {
  postId: number;
  group: ScopeGroup;
  probability: number | null;
  /** The second model's answer where it read the post, else whether Jev's probability says so. */
  matches: boolean | null;
  /** What the second model says of it; null when it didn't read it. */
  reader: boolean | null;
  /** What a person says of it (#167). */
  judged: boolean | null;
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
