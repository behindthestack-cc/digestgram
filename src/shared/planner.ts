import type { LanguageCode } from './languages.js';
import type { LastPost } from './silentChannel.js';
import type { ChannelCandidate, InterviewAnswer, ProjectBrief, QuestionTarget, ReasoningEffort, Seed } from './types.js';

/**
 * The planner's shared types: the lookup and (extended by later tickets) the interview rounds.
 * The answer record and the question targets live in ./types.ts.
 */

/** A web source of the lookup's fact sheet. */
export interface LookupSource {
  url: string;
  title: string;
  content: string;
}

/** A Telegram channel the lookup read, with excerpts of its latest posts. */
export interface LookupChannel extends ChannelCandidate {
  excerpts: string[];
  lastPost: LastPost;
  /** No post within the default window, or within 7 days if that is longer. */
  silent: boolean;
}

/** What the planner found out on its own before the first round. */
export interface LookupResult {
  keywords: string[];
  /** A short fact sheet about the bubble. Empty when the planner model could not be reached. */
  factSheet: string;
  sources: LookupSource[];
  channels: LookupChannel[];
  searchCount: number;
  costUsd: number;
  subscriptionTokens?: number;
  warnings: string[];
  model: string | null;
}

// ------------------------------------------------------------------ the interview

/** How many questions a round may hold, and how many rounds an interview may run. */
export const ROUND_MAX_QUESTIONS = 5;
export const INTERVIEW_MAX_ROUNDS = 4;

/** One question of a round. `recommended` is the prefilled recommended answer. */
export interface RoundQuestion {
  id: string;
  question: string;
  why?: string;
  kind: 'text' | 'choice' | 'multi';
  options?: string[];
  placeholder?: string;
  recommended: string;
  target: QuestionTarget;
}

/**
 * One round as the client keeps it. A record with a `correction` and no questions marks that the
 * one correction round was used (the endpoint is stateless).
 */
export interface RoundRecord {
  questions: RoundQuestion[];
  answers: InterviewAnswer[];
  /** The round note. */
  note: string;
  correction?: string;
}

export type RoundAction = 'next' | 'good_enough' | 'correct';

export interface RoundRequest {
  description: string;
  lookup: LookupResult;
  rounds: RoundRecord[];
  action: RoundAction;
  correction?: string;
  /** With `correct`: the summary as the user has edited it. The correction starts from it. */
  summary?: InterviewSummary;
}

/** The interview summary: the brief as it will be stored. */
export interface InterviewSummary {
  /** The digest language, a code of the language table. */
  language: LanguageCode;
  topicStatement: string;
  coverage: string[];
  sections: string[];
  filterRules: string[];
  sourceNote: string;
  keywords: string[];
}

export type RoundResponse =
  | { done: false; round: number; questions: RoundQuestion[]; costUsd: number; subscriptionTokens?: number; model: string | null }
  | {
      done: true;
      summary: InterviewSummary;
      costUsd: number;
      subscriptionTokens?: number;
      model: string | null;
      /** True when the planner could not write the summary: it was built from the answers. */
      builtWithoutPlanner: boolean;
    };

// ------------------------------------------------------------------ the sample paragraph

/** `POST /api/planner/sample`: the brief, the chosen seeds and the settings step's language and effort. */
export interface SampleRequest {
  brief: ProjectBrief;
  seeds: Seed[];
  language: string;
  reasoningEffort?: ReasoningEffort | null;
}

/** The sample paragraph with what it cost. When it was skipped, `paragraph` is empty and `note` says why. */
export interface SampleResponse {
  paragraph: string;
  costUsd: number;
  subscriptionTokens?: number;
  postsUsed: number;
  note?: string;
}
