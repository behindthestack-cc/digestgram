// Saved and supplied prompts (#111): what the server and the pages share.

import type { QuestionBody, QuestionFormData } from './questionForm.js';

export const MAX_PROMPT_NAME = 80;

/** What a prompt holds. A value that is left out means the default of the day it is used. */
export type PromptValues = Omit<QuestionBody, 'basedOn'> & { question: string; columns: QuestionBody['columns'] };

/** Which prompt a result was asked with, and which wording of it. */
export interface PromptRef {
  id: string;
  name: string;
  /** The wording number of a supplied prompt; null for a saved one. */
  wording: number | null;
  /** When a saved prompt was last changed; null for a supplied one. */
  changedAt: string | null;
  /** The form was changed before the question was asked. */
  changed: boolean;
}

/** The supplied prompt a saved one was copied from. */
export interface CopiedFrom {
  id: string;
  name: string;
  wording: number;
  /** The supplied one has a newer wording since. */
  improved: boolean;
}

export interface PromptEntry {
  id: string;
  kind: 'supplied' | 'saved';
  name: string;
  /** A supplied prompt's sentence about itself. */
  description: string | null;
  wording: number | null;
  changedAt: string | null;
  values: PromptValues;
  copiedFrom: CopiedFrom | null;
  /** Its question is about comments (#125), so the form says when none are read. */
  needsComments?: true;
}

/** A value of a saved copy that differs from its supplied original. */
export interface PromptDifference {
  key: 'question' | 'columns' | 'language' | 'readerInstructions' | 'reconcilerInstructions' | 'readerModel' | 'reconcilerModel' | 'partChars';
  original: unknown;
  yours: unknown;
}

export interface PromptUse {
  analysisId: string;
  question: string;
  createdAt: string;
}

export interface PromptPage {
  prompt: PromptEntry;
  /** Empty for a supplied prompt, and for a saved one that was copied from none. */
  differences: PromptDifference[];
  uses: PromptUse[];
  /** What the form that changes it starts with where the prompt says nothing. */
  defaults: QuestionFormData['defaults'];
}

export interface ListedPrompt extends PromptEntry {
  /** How many results were asked from it. */
  uses: number;
}
