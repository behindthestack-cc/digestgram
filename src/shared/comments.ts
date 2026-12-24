// What the API and the pages say about the comments of a selection.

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
}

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
  channelTitle: string;
  username: string | null;
  date: number;
  excerpt: string;
  url: string;
  state: CommentPostState;
  why: 'total_limit' | 'stopped' | null;
  /** The comments of it that are in this set. */
  read: number;
  /** How many comments it has, as Telegram said last, or as the walk stored; null when unknown. */
  total: number | null;
  /** Whether every comment of the thread was read, so that the numbers of answers are complete. */
  whole: boolean;
  /** For "most reactions or replies": from how many of the oldest comments it was chosen. */
  pool: number | null;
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
  run: { id: Id; status: 'running' | 'done' | 'failed' | 'cancelled'; error: string | null } | null;
  /** The posts it was fetched for, those with the most comments first. */
  posts: CommentPostView[];
  /** The requests that were sent beyond the planned ones. */
  extraRequests: number;
  /** The comments these posts have, as far as their numbers are known. */
  exist: number;
  /** Whether some post has no number, so `exist` is only a lower bound. */
  existOpen: boolean;
}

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
}
