// What the form of a question and the server share: its limits, what the server offers as defaults
// and what the estimate says.

import type { Column } from './questions.js';

export const MAX_INSTRUCTIONS = 8000;
export const MAX_MODEL_ID = 200;
/** A part is never more than 100 posts (readers/limits.ts), so a larger size changes nothing. */
export const MAX_PART_CHARS = 10_000_000;

/** What a question can be sent with. A value that is left out takes its default. */
export interface QuestionBody {
  question: string;
  columns: Column[];
  /** A language code, or `auto` for the language of the question. */
  language?: string;
  instructions?: { reader?: string };
  models?: { reader?: string };
  partChars?: number;
}

/** What the form starts from. */
export interface QuestionFormData {
  defaults: {
    instructions: { reader: string };
    /** What the code adds to the instructions, shown and not editable. */
    fixed: { reader: string };
    models: { reader: string };
    partChars: number;
    /** The project's digest language: a code, or `auto`. */
    projectLanguage: string;
  };
  /** The values of the analysis the form was started from, or null. */
  from: QuestionFrom | null;
}

export interface QuestionFrom {
  question: string;
  columns: Column[];
  /** A code, `auto`, or null when the language of that analysis is none of the list any more. */
  language: string | null;
  languageName: string;
  instructions: { reader: string };
  models: { reader: string };
  partChars: number;
}

/** What asking would cost and how long it would take, worked out from the requests it would send. */
export interface QuestionEstimate {
  posts: number;
  /** The parts, and so the readers' requests. */
  parts: number;
  model: string;
  /** Null when the price of the model isn't known. */
  costUsd: number | null;
  seconds: number;
}

/** A suggestion of columns, and what asking for it cost. */
export interface ColumnSuggestion {
  columns: Column[];
  costUsd: number;
}
