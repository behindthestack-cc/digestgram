// A question asked of a selection, its columns and its findings: what the server and the pages share.

import type { Id } from './types.js';

export const MAX_QUESTION_LENGTH = 2000;
export const MAX_COLUMNS = 12;
export const MAX_COLUMN_NAME = 60;
export const MAX_COLUMN_DESCRIPTION = 500;
export const MAX_COLUMN_VALUES = 30;
export const MAX_VALUE_LENGTH = 100;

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

/** Why a finding is unverified: its quote isn't in its post, or its post wasn't in the reader's part. */
export type UnverifiedReason = 'not_in_post' | 'not_in_part';

/** What happened to one part of a selection. */
export type ReadingState = 'read' | 'failed' | 'not_reached';

export type AnalysisState = 'running' | 'finished' | 'incomplete';

/** A question of a selection as a list shows it. */
export interface QuestionSummary {
  id: Id;
  selectionId: Id;
  runId: Id | null;
  createdAt: string;
  /** `finished`: every post was read, and it never changes again. */
  status: AnalysisState;
  question: string;
  /** How many posts the selection gave the readers, and how many of them were read. */
  posts: number;
  postsRead: number;
  findings: number;
  unverified: number;
  postsWithFindings: number;
}

export interface PartView {
  number: number;
  posts: number;
  state: ReadingState;
  error: string | null;
}

export interface AnalysisView extends QuestionSummary {
  projectId: Id;
  projectName: string;
  collectionId: Id;
  selectionName: string | null;
  columns: Column[];
  /** The language of the translations, by its name. */
  language: string;
  reader: string;
  parts: PartView[];
}

/** One row of the table. `values` are in the order of the columns. */
export interface FindingView {
  id: number;
  part: number;
  /** Null when the reader named a post that wasn't in its part: then there is no channel, date or link. */
  postId: number | null;
  quote: string;
  quoteStart: number | null;
  quoteEnd: number | null;
  translation: string;
  verified: boolean;
  reason: UnverifiedReason | null;
  values: FieldValue[];
  channel: string | null;
  date: number | null;
  url: string | null;
}
