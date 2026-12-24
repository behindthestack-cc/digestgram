// A question asked of a selection, its columns and its findings: what the server and the pages share.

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
