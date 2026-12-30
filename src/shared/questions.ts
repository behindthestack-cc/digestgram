// A question asked of a selection, its columns and its findings: what the server and the pages share.

import type { OriginsView } from './origin.js';
import type { DayMark } from './dayMark.js';
import type { WrittenAnswer } from './answers.js';
import type { CommentWay } from './comments.js';
import type { Side, SideCounts } from './commentSide.js';
import type { PromptRef } from './prompts.js';
import type { PartView } from './reading.js';
import type { MadeFromIt, OnlyView } from './madeFrom.js';
import type { Id, RunSummary } from './types.js';

export const MAX_QUESTION_LENGTH = 2000;
export const MAX_COLUMNS = 12;
export const MAX_COLUMN_NAME = 60;
export const MAX_COLUMN_DESCRIPTION = 700;
export const MAX_COLUMN_VALUES = 30;
export const MAX_VALUE_LENGTH = 100;
/** The reason why a finding was excluded. */
export const MAX_REASON_LENGTH = 500;

/** The value every fixed list has: what the readers say when a post doesn't tell. */
export const UNCLEAR = 'unclear';

/** One piece of information a question asks for in every finding. */
export interface Column {
  name: string;
  /** A sentence that says what belongs in it. */
  description: string;
  type: 'text' | 'list';
  /** The values of a fixed list, `unclear` among them; empty for free text. */
  values: string[];
}

/** A finding's value of one column. `said` is what the model said where it wasn't one of the list. */
export interface FieldValue {
  value: string;
  said?: string;
}

/**
 * Why a finding is unverified: its quote isn't in its post, its post wasn't in the reader's part, or
 * the post says nearly the same in other words than the reader wrote, which the finding then shows.
 */
export type UnverifiedReason = 'not_in_post' | 'not_in_part' | 'wording_differs' | 'not_in_comment' | 'no_such_comment';

export type AnalysisState = 'running' | 'finished' | 'incomplete';

/** A question of a selection as a list shows it. */
export interface QuestionSummary {
  /** Only of a question that read just the posts with the comments of a set (#125): of how many posts. */
  onlyCommented?: number;
  id: Id;
  selectionId: Id;
  runId: Id | null;
  createdAt: string;
  /** `finished`: every post was read and the answer is there. It never changes again. */
  status: AnalysisState;
  question: string;
  /** The prompt it was asked from. */
  prompt?: PromptRef;
  /** How many posts the selection gave the readers, and how many of them were read. */
  posts: number;
  postsRead: number;
  findings: number;
  unverified: number;
  /** How many verified findings show the post's words for a quote that differed from them in form. */
  corrected: number;
  postsWithFindings: number;
  /** The analysis whose findings it took over to write its answer again; null for one that read posts itself. */
  madeFrom: AnalysisMadeFrom | null;
  /** Of one that read only the posts a result cites (#113). */
  only?: OnlyView;
  /** The selections and questions made from it (#113); absent when there are none. */
  madeFromIt?: MadeFromIt[];
}

export interface AnalysisMadeFrom {
  id: Id;
  /** Null once it was deleted. */
  createdAt: string | null;
  deleted: boolean;
}

/** A finding's post as it was stored, to show the quote in it. */
export interface FindingPost {
  channel: string;
  /** Unix seconds. */
  date: number;
  /** When the walk that read it ran. */
  capturedAt: string;
  views: number;
  url: string;
  text: string;
  /** Of a finding of a comment (#125): the comment the quote is from. */
  comment?: CommentBesidePost | { deleted: true };
}

/** What a comment's writer is called beside its own text, and only there: a number counts within that post. */
export interface CommentWriter {
  by: CommentAuthor;
  /** Of a commenter: 1, 2, 3 in the order they first wrote under this post. */
  commenter?: number;
}

export interface CommentBesidePost extends CommentWriter {
  /** Unix seconds. */
  date: number;
  url: string;
  text: string;
  /** The comment it answers; null for an answer to the post, 'not_read' and 'no_words' where there is none to show. */
  answers: (CommentWriter & { text: string }) | 'not_read' | 'no_words' | null;
  /** The side of the comment towards the post, where it was recorded. */
  side?: Side;
}

/** Which comments an analysis read (#125): how the set was chosen, and its numbers for the posts asked. */
export interface AnalysisComments {
  setId: Id;
  /** When the set was fetched. */
  fetchedAt: string;
  way: CommentWay;
  share: number | null;
  posts: 'all' | 'most' | 'marked';
  perPost: number;
  total: number;
  /** Chosen comments with words; of them, those that were read so far, and under how many posts. */
  chosen: number;
  read: number;
  postsWithComments: number;
  /** Chosen ones without words; how many comments all the posts asked have (`existOpen`: at least). */
  withoutWords: number;
  /** Only where just the posts with these comments were asked: of how many posts. */
  onlyOf?: number;
  exist: number;
  existOpen: boolean;
  /** The set was deleted: the quotes stay, nothing around them does. */
  deleted: boolean;
  /** The sides of the comments that were read towards their posts, by Jev; absent where they weren't recorded. */
  sides?: SideCounts;
}

export interface TakenOver {
  posts: number;
  /** The collection whose analysis really read them, and when. */
  from: string;
  readAt: string;
}

export interface AnalysisView extends QuestionSummary {
  /** Only where the posts have an origin (#162). */
  origins: OriginsView | undefined;
  /** Only of a question that read comments too. */
  comments?: AnalysisComments;
  /** What was expected before it started (#107); null or absent where nothing was stored. */
  estimate?: { costUsd: number | null; costHighUsd?: number | null } | null;
  projectId: Id;
  projectName: string;
  collectionId: Id;
  selectionName: string | null;
  columns: Column[];
  /** The language of the translations, by its name. */
  language: string;
  reader: string;
  parts: PartView[];
  /** OpenRouter refused what the reader's model was asked: the model is gone, or won't take the request. */
  readerRefused?: boolean;
  /** The model that writes the answer, or wrote it. */
  reconciler: string;
  /** Null while it isn't written, and when writing it didn't end well. */
  answer: WrittenAnswer | null;
  /** How many findings are excluded, and how many that the answer could rest on were since it was written. */
  excluded: number;
  excludedSince: number;
  /** How many that it was written without were taken back since (#129); 0 where an older answer doesn't say. */
  takenBackSince?: number;
  /** What all its jobs cost. */
  costUsd: number;
  subscriptionTokens?: number;
  /** Posts that no reader read for it: their findings are those of an earlier reading (#161). Absent where there are none. */
  takenOver?: TakenOver[];
  /** How the job that read the posts ended, for why parts weren't read. */
  reading: { status: RunSummary['status']; error: string | null } | null;
}

/** What wrote a comment, by kind alone: no number, so that no table or file lists by commenter. */
export type CommentAuthor = 'commenter' | 'channel' | 'admin' | 'bot';

/** One row of the table. `values` are in the order of the columns. */
export interface FindingView {
  id: number;
  /** What people see and the answer names: 1 to N in the table's order. */
  number: number;
  part: number;
  /** Left out by hand (#108). */
  excluded: boolean;
  /** Why it was excluded, where the user said. */
  excludedReason: string | null;
  channelId: string | null;
  /** Null when the reader named a post that wasn't in its part: then there is no channel, date or link. */
  postId: number | null;
  quote: string;
  /** What the reader wrote, where `quote` is the post's passage for it and not word for word the same; otherwise null. */
  readerQuote: string | null;
  quoteStart: number | null;
  quoteEnd: number | null;
  translation: string;
  verified: boolean;
  reason: UnverifiedReason | null;
  values: FieldValue[];
  /** Of a finding of a comment: the channel is that of the post it stands under. */
  channel: string | null;
  /** Of the post, or of the comment; null for a comment that was deleted since. */
  date: number | null;
  /** To the post, or to the comment. */
  url: string | null;
  /** The days that don't fit the post (#150); absent where code marked none. */
  dayMarks: DayMark[] | undefined;
  /** Of a finding of a comment (#125); absent for one of a post. `by` is null once the comments were deleted. */
  comment?: { msgId: number; by: CommentAuthor | null };
  /** Of a finding of a comment: the side of the whole comment towards its post, by Jev; absent where it wasn't recorded. */
  commentSide?: Side;
  /** Where posts have an origin (#162): the places of its post's in `AnalysisView.origins.names`. */
  origins: number[] | undefined;
}
