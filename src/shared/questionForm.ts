// What the form of a question and the server share: its limits, what the server offers as defaults
// and what the estimate says.

import type { PromptEntry, PromptRef } from './prompts.js';
import type { Column } from './questions.js';
import type { CommentWay } from './comments.js';
import type { OnlyRequest, ResultKind } from './madeFrom.js';

export const MAX_INSTRUCTIONS = 8000;
export const MAX_MODEL_ID = 200;
/** A part is never more than 100 posts (readers/limits.ts), so a larger size changes nothing. */
export const MAX_PART_CHARS = 10_000_000;

/** A value for each of the two models a question asks: the readers and the reconciler. */
export interface ByRole {
  reader: string;
  reconciler: string;
}

export type Role = keyof ByRole;

/** The kinds of request the reconciler gets. One that has nothing to do isn't sent. */
export type AnswerStage = 'group' | 'names' | 'merge' | 'check' | 'write';

/** What a question can be sent with. A value that is left out takes its default. */
export interface QuestionBody {
  question: string;
  columns: Column[];
  /** A language code, or `auto` for the language of the question. */
  language?: string;
  instructions?: Partial<ByRole>;
  models?: Partial<ByRole>;
  partChars?: number;
  /** Read only the posts a result cites (#113). */
  only?: OnlyRequest;
  /** Read the comments of this set of the selection too (#125). */
  comments?: { set: string; onlyPosts?: boolean };
  /** The prompt the form was filled from, or the earlier analysis whose prompt it keeps. */
  basedOn?: BasedOn;
  /** No request says anything of the posts' origins (#162). */
  hideOrigin?: boolean;
  /** False switches the scope check off for this one question (#148). */
  scopeCheck?: boolean;
}

/** The posts a result cites, as the form offers them beside all the posts of the selection. */
export interface QuestionAfter {
  only: OnlyRequest;
  kind: ResultKind;
  /** The question, or the digest's title. */
  name: string;
  posts: number;
  all: number;
  /** Of an analysis: whether it has an answer, which decides which findings count. */
  answered?: boolean;
}

export type BasedOn = { prompt: string } | { analysis: string };

/** What the form starts from. */
export interface QuestionFormData {
  defaults: {
    instructions: ByRole;
    /** What the code adds to the instructions, shown and not editable. */
    fixed: { reader: string; reconciler: Record<AnswerStage, string> };
    models: ByRole;
    partChars: number;
    /** The project's digest language: a code, or `auto`. */
    projectLanguage: string;
  };
  /** The values of the analysis the form was started from, or null. */
  from: QuestionFrom | null;
  /** The names of the origins the selection's posts have (#162); absent when they have none. */
  origins?: string[];
  /** Only when the form was opened after a result (#113). */
  after?: QuestionAfter;
  /** The supplied and the saved prompts, to choose from. */
  prompts?: PromptEntry[];
  /** The finished comment sets of the selection that have comments, the latest first (#125); absent when there are none. */
  commentSets?: FormCommentSet[];
}

export interface FormCommentSet {
  id: string;
  createdAt: string;
  way: CommentWay;
  comments: number;
  /** The posts it has comments of. */
  posts: number;
  /** Those Jev could judge against their post (commenters' with text, under a post with text), and of them without judgement. */
  judgeable?: number;
  unjudged?: number;
}

export interface QuestionFrom {
  question: string;
  columns: Column[];
  /** A code, `auto`, or null when the language of that analysis is none of the list any more. */
  language: string | null;
  languageName: string;
  instructions: ByRole;
  models: ByRole;
  partChars: number;
  /** The prompt that analysis was asked from. */
  prompt?: PromptRef;
  /** That analysis, where the form wasn't opened with its id (#149). */
  analysis?: string;
  /** The question for the posts of the check a selection was made for, where the user changed it (#149). */
  postQuestion?: string;
  /** The comment set it read (#125), and whether only the posts with these comments; absent where every post had some. */
  commentSet?: string;
  onlyCommented?: boolean;
  /** Whether it hid the posts' origins from the models (#162). */
  hideOrigin?: boolean;
}

/** The low and the high end of an expected cost; null when a price isn't known. */
export interface CostRange {
  costUsd: number | null;
  costHighUsd: number | null;
}

/** What asking would cost and how long it would take, worked out from the requests it would send. */
export interface QuestionEstimate {
  posts: number;
  /** The parts, and so the readers' requests. */
  parts: number;
  /**
   * Readers and written answer together, the low and the high end of what it is expected to cost (#130);
   * null when a price isn't known.
   */
  costUsd: number | null;
  costHighUsd: number | null;
  /** The chosen models whose price isn't known. */
  unpriced: string[];
  /** How many findings the two ends assume. */
  assumedFindings: number;
  assumedFindingsHigh: number;
  /** A trial of this question made the range closer. */
  fromTrial: boolean;
  seconds: number;
  /** Where comments are read too (#125): how many, under how many posts, and the cost without them. */
  comments?: { read: number; posts: number };
  /** With a chosen set: of the posts that would be read, those with comments of it, which the form can read alone. */
  commented?: { posts: number; of: number };
  without?: { costUsd: number | null; costHighUsd: number | null };
  /** A trial of the drawn posts: the readers alone, without a written answer (#110). */
  trial?: { posts: number; costUsd: number | null; costHighUsd: number | null };
}

/** A suggestion of columns, and what asking for it cost. */
export interface ColumnSuggestion {
  columns: Column[];
  costUsd: number;
  subscriptionTokens?: number;
}
