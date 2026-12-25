// What the API and the pages say about the comments of a selection.

import type { CommentStanding, OwnTally, Reaction, Stance } from './commentNumbers.js';
import type { FewAccounts } from './commentAccounts.js';
import type { QuestionDraft, SetQuestion } from './commentQuestions.js';
import type { Id } from './types.js';

/**
 * How the comments of a post are chosen. spread: blocks at even distances from the first to the last
 * comment. newest: the last ones. most: the most reactions or replies among the oldest 1,000.
 */
export type CommentWay = 'spread' | 'newest' | 'most';

/** Which posts of a selection a fetch reads, how their comments are chosen, and how many at most. */
export interface CommentChoice {
  choose: CommentWay;
  /** A share of a post's comments in percent, as a second limit per post. */
  share: number | null;
  posts: 'all' | 'most' | 'marked';
  /** With `most`: how many posts. */
  most?: number;
  /** With `marked`: their ids. */
  marked?: number[];
  perPost: number;
  total: number;
  /** The user's own questions; without the field the project goes on remembering what it did. */
  questions?: QuestionDraft[];
}

/** What a comment set was fetched with, stored with it. */
export interface CommentSettings {
  version: 1;
  /** How the comments of a post are chosen. */
  choose: CommentWay;
  /** Missing in sets of #119, which have none. */
  share?: number | null;
  posts: CommentChoice['posts'];
  most: number | null;
  /** How many posts were marked. */
  marked: number | null;
  perPost: number;
  total: number;
  /** From which probability on a comment counts as hostile. */
  hostileFrom: number;
  /** From which confidence of Jev's on a stance counts; under it the comment is unsure. */
  sureFrom: number;
  /** From which probability on the answer to a yes/no question of the user counts as yes. */
  yesFrom?: number;
}

/** The questions Jev is asked about a comment. */
export type CommentQuestion = 'stance' | 'hostile';

/** An answer of Jev as it is stored: of the choice its probabilities, of yes or no the probability of yes. */
export type StoredAnswer =
  | { choice: Stance; confidence?: number; probabilities?: Partial<Record<Stance, number>> }
  /** Of a choice of the user: the key of its value. */
  | { option: string; confidence?: number; probabilities?: Record<string, number> }
  | { noul: number; confidence?: number };

export type CommentSetStatus = 'being_made' | 'finished' | 'incomplete';

/**
 * Where a post of a set stands. partly: less than was asked for, and `why` says which of the two
 * reasons. none: it has no comments. closed: closed or deleted since the walk. private: the group
 * can't be read without joining. channel_gone: the channel isn't found under its name any more.
 * no_number: Telegram gave no number (a further part of an album).
 */
export type CommentPostState =
  | 'not_reached'
  | 'reading'
  | 'read'
  | 'partly'
  | 'left_out'
  | 'none'
  | 'closed'
  | 'private'
  | 'channel_gone'
  | 'no_number'
  | 'error';

export interface CommentPostView {
  postId: number;
  msgId: number;
  /** Telegram's id of the channel, which tells channels of one title apart. */
  channelId: string;
  channelTitle: string;
  username: string | null;
  date: number;
  excerpt: string;
  url: string;
  state: CommentPostState;
  why: 'total_limit' | 'stopped' | null;
  /** Whether it has text; without, only hostility is asked of its comments. */
  hasText: boolean;
  /** The comments of it that are in this set. */
  read: number;
  /** How many comments it has, as Telegram said last, or as the walk stored; null when unknown. */
  total: number | null;
  /** Whether every comment of the thread was read, so that the numbers of answers are complete. */
  whole: boolean;
  /** For "most reactions or replies": from how many of the oldest comments it was chosen. */
  pool: number | null;
  reaction: Reaction;
  /** Where few accounts wrote much of its comments (#123); else null. */
  fewAccounts: FewAccounts | null;
  /** The answers to the set's own questions, in their order. */
  own: OwnTally[];
  /** The comments that miss an answer to some question of the set, the app's or the user's. */
  waiting: number;
}

export interface CommentSetSummary {
  id: Id;
  runId: Id | null;
  createdAt: string;
  status: CommentSetStatus;
  settings: CommentSettings;
  comments: number;
  /** The posts it has comments of. */
  postsWithComments: number;
}

export interface CommentSetView extends CommentSetSummary {
  selectionId: Id;
  projectId: Id;
  /** The run that fetched it. */
  run: SetRun | null;
  /** The newest run that asked Jev about its comments; null when none did. */
  judgedBy: SetRun | null;
  /** The posts it was fetched for, those with the most comments first. */
  posts: CommentPostView[];
  /** The same for the set, without what each account wrote: that could be looked up under the posts. */
  fewAccounts: { accounts: number; wrote: number; of: number } | null;
  /** The user's own questions. */
  questions: SetQuestion[];
  /** The requests that were sent beyond the planned ones. */
  extraRequests: number;
  /** The comments these posts have, as far as their numbers are known. */
  exist: number;
  /** Whether some post has no number, so `exist` is only a lower bound. */
  existOpen: boolean;
  /** How far Jev's judgement was tried on comments in these languages; null for other languages. */
  reliability: string | null;
}

export interface SetRun {
  id: Id;
  status: 'running' | 'done' | 'failed' | 'cancelled';
  error: string | null;
}

/** What it takes to ask Jev about comments. */
export interface JudgingCost {
  comments: number;
  requests: number;
  /** null when the price isn't to be had. */
  costUsd: number | null;
  /** Why Jev can't be asked; null when it can. */
  blocked: string | null;
}

/** The comments behind one number of a post. */
export const SHOWN_BY = ['support', 'oppose', 'mixed', 'unrelated', 'unsure', 'hostile', 'without'] as const;
/** A number of the app's two questions, or `q:<question id>:<value key>` or `q:<question id>:without`. */
export type ShownBy = (typeof SHOWN_BY)[number] | `q:${string}:${string}`;

export type CommentWho = { kind: 'commenter'; number: number } | { kind: 'channel' | 'admin' | 'bot' };

export interface CommentView {
  msgId: number;
  date: number;
  text: string;
  reactions: number;
  who: CommentWho;
  /**
   * The comment it answers; null for an answer to the post. read: it is among the chosen ones. quote:
   * the words of one that wasn't chosen and is kept only to say what is answered.
   */
  replyTo: { msgId: number; read: boolean; who: CommentWho | null; quote: string | null; url: string } | null;
  /** The answers to it among the comments read. */
  replies: number;
  place: number;
  url: string;
  standing: CommentStanding;
  /** Jev's answers; null where there is none. */
  stance: Stance | 'unsure' | null;
  /** What Jev leaned to where the stance is unsure. */
  leaned: Stance | null;
  hostile: boolean | null;
  probabilities: { stance?: Partial<Record<Stance, number>>; hostile?: number };
  /** The questions of the user it was asked; `answer` is the key of its value, null for none. */
  own: { id: Id; answer: string | null }[];
}

export interface CommentPage {
  comments: CommentView[];
  /** The `before` of the next page; null at the end. */
  next: number | null;
}

/** What a fetch with these settings would take. */
export interface CommentEstimate {
  posts: number;
  requests: number;
  seconds: number;
  comments: number;
  /** Some posts have no number of comments yet, so it can only be at most this much. */
  atMost: boolean;
  /** Posts whose channel has no public name, so that no comment of them can be read; absent when there are none. */
  unnamed?: number;
}

/** A post of a selection that can be chosen for a fetch. */
export interface CommentCandidate {
  postId: number;
  channelTitle: string;
  date: number;
  excerpt: string;
  /** null: Telegram gave none, or an older collection has none. */
  comments: number | 'none' | null;
}

export interface CommentSetsOfSelection {
  sets: CommentSetSummary[];
  defaults: { perPost: number; total: number };
  /** What the project asked last, for the next form. */
  questions: QuestionDraft[];
}

/** The groups that examples are given of. */
export const EXAMPLE_GROUPS = ['support', 'oppose', 'mixed', 'hostile'] as const;
export type ExampleGroup = (typeof EXAMPLE_GROUPS)[number];

/** A comment shown as an example: nothing about who wrote it, not even the number. */
export interface CommentExample {
  postId: number;
  date: number;
  text: string;
  url: string;
}

export interface CommentExamples {
  examples: Record<ExampleGroup, CommentExample[]>;
}

/** The posts of a selection whose comments were read, each with the newest set that has them. */
export interface CommentedPosts {
  /** The channel and message id name the post in the lists of the selection's page. */
  posts: { channelId: string; msgId: number; postId: number; setId: Id }[];
}
