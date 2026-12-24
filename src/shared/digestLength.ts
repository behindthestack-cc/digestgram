// How long a digest is (#112): one table for everything that a length decides.

export type DigestLength = 'short' | 'medium' | 'long';

export const DIGEST_LENGTH_IDS: readonly DigestLength[] = ['short', 'medium', 'long'];

/** What a project without a choice gets, which is every project from before the lengths. */
export const DEFAULT_LENGTH: DigestLength = 'medium';

export interface LengthRules {
  label: string;
  /** The words of the whole digest, as the writer is told. */
  words: number;
  /** The most blocks of a section and entries of `notable`. */
  blocks: number;
  notable: number;
  /** How many of the most important stories the writer is told to cover. */
  stories: string;
  /** The writer's budget of posts, as a share of `llm.writerMaxInputChars`. */
  inputShare: number;
  /**
   * The least tokens the writer may write in, thinking included. Null takes `llm.writerMaxTokens`,
   * as before the lengths; a length with a number gets it, and more where the setting says more.
   */
  room: number | null;
}

export const DIGEST_LENGTHS: Record<DigestLength, LengthRules> = {
  short: { label: 'Short', words: 300, blocks: 3, notable: 3, stories: '2-3', inputShare: 0.5, room: null },
  medium: { label: 'Medium', words: 900, blocks: 5, notable: 5, stories: '5-7', inputShare: 1, room: null },
  // A plain request of the default writer with 34,000 tokens of room came back complete after 326 s
  // with 32,668 of them written; a long digest is thought about for longer than that one.
  long: { label: 'Long', words: 2500, blocks: 10, notable: 10, stories: '12-18', inputShare: 2, room: 48_000 },
};

/** The most characters of a project's own instructions for the digest. */
export const MAX_DIGEST_INSTRUCTIONS = 10_000;

/** "about 900 words" */
export const lengthWords = (length: DigestLength): string => `about ${DIGEST_LENGTHS[length].words.toLocaleString('en-US')} words`;

export const lengthLabel = (length: DigestLength): string => DIGEST_LENGTHS[length].label;

/** A range in US dollars: what a model writes, and so what it costs, isn't known before. */
export interface CostRange {
  min: number;
  max: number;
}

/** One length as it is offered where a digest is started. */
export interface LengthChoice {
  length: DigestLength;
  /** Null where a price is unknown. */
  costUsd: CostRange | null;
  /** What to know before choosing it, such as a model that can’t write that much. */
  warning?: string;
}

/** What a project's digest is written with, and what each length of it costs. */
export interface DigestPromptView {
  /** The project's last choice. */
  length: DigestLength;
  choices: LengthChoice[];
  /** The instructions the app brings, and the project's own; null where it has none. */
  original: string;
  own: string | null;
  /** What the app adds to the instructions, whatever they say. */
  fixed: { citing: string; form: string };
  wording: number;
}

/** The digest as it stands among the supplied prompts. */
export interface SuppliedDigest {
  id: string;
  name: string;
  description: string;
  /** The number of what a digest's models are asked. */
  wording: number;
}

export const SUPPLIED_DIGEST = {
  id: 'digest',
  name: 'Digest',
  description: 'A readable document that sums up a selection, short, medium or long, with its sources.',
};
