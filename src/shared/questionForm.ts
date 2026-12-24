// What the form of a question and the server share: its limits, what the server offers as defaults
// and what the estimate says.

import type { Column } from './questions.js';
import type { OnlyRequest, ResultKind } from './origins.js';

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

/** The kinds of request the reconciler gets: `answer` alone when the findings fit into one, otherwise the others. */
export type AnswerStage = 'answer' | 'group' | 'names' | 'merge' | 'write';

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
  /** Only when the form was opened after a result (#113). */
  after?: QuestionAfter;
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
}

/** What asking would cost and how long it would take, worked out from the requests it would send. */
export interface QuestionEstimate {
  posts: number;
  /** The parts, and so the readers' requests. */
  parts: number;
  /** Readers and written answer together; null when a price isn't known. */
  costUsd: number | null;
  /** The chosen models whose price isn't known. */
  unpriced: string[];
  /** How many findings the answer's share assumes. */
  assumedFindings: number;
  seconds: number;
}

/** A suggestion of columns, and what asking for it cost. */
export interface ColumnSuggestion {
  columns: Column[];
  costUsd: number;
}
