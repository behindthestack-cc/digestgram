// The written answer of a question, as it is stored and shown: what the server and the pages share.
// Its texts are a model's: checked by code where they can be, and always shown as text.

import type { CommentAuthor } from './questions.js';

/** How the job's error begins when the reconciler didn't deliver; the page's own title says it already. */
export const ANSWER_FAILED = 'The answer couldn’t be written.';

export type CommentsSaid = { comments: number; posts: number; commenters?: number } & Partial<Record<Exclude<CommentAuthor, 'commenter'>, number>>;

export interface Statement {
  text: string;
  /** The findings it rests on, by number. Only verified and not excluded ones. */
  findings: number[];
  /** How many numbers it named that don't exist or may not be used. */
  takenOut: number;
  /** Of an answer about comments (#125): it names no finding, and all its numbers are counts the request held. */
  counted?: true;
  /**
   * Of one that rests on comments, counted by code: how many comments, under how many posts, by how
   * many commenters where that is one post and known, how many of them are by the channel itself, an admin or a
   * bot, and how many posts its other findings are of.
   */
  said?: { posts?: number; comments: CommentsSaid };
}

export interface AnswerSection {
  title: string;
  statements: Statement[];
}

/** Findings that say the same, with how many say it, counted by code. */
export interface FindingGroup {
  text: string;
  findings: number[];
  /** How many channels say it; 0 for a group of comments. */
  channels: number;
  /**
   * Of a group of comments (#125): who wrote them, by kind, how many comments they are and under how
   * many posts. `commenters` only where all are under one post: nobody is counted across posts.
   */
  by?: CommentAuthor;
  comments?: number;
  posts?: number;
  commenters?: number;
  /** How many of those channels only repeat one another's post text, and how many different texts there are. */
  copying: number;
  texts: number;
  /** How many of its posts are forwards. Where from isn't stored. */
  forwards: number;
  /** Who says it, and of what: the values that all its findings have, names as they are unified. Before #130 some of the values they have. */
  values?: { column: string; values: string[] }[];
}

/** A value of a free text column that is shown as the same as another spelling. The original stays. */
export interface UnifiedName {
  column: string;
  value: string;
  shownAs: string;
}

export interface Answer {
  sections: AnswerSection[];
  groups: FindingGroup[];
  names: UnifiedName[];
  /** Set where a request that groups, names, compares or checks got no usable answer (#130). */
  uncompared?: true;
}

/** An answer as an analysis stores it. */
export interface WrittenAnswer extends Answer {
  /** Null when there was no finding to write from, so that no model was asked. */
  model: string | null;
  writtenAt: string;
  /** What writing it cost, this time. */
  costUsd: number;
  subscriptionTokens?: number;
  /** How many findings it was written from (#130); not in an answer that was stored before. */
  from?: number;
  /** The verified findings that were excluded when it was written, by number (#129). */
  heldBack?: number[];
  /** Its requests held no day that code had marked (#150); not in an answer that was stored before. */
  daysChecked?: boolean;
}
