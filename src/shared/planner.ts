import type { ChannelCandidate } from './types.js';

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
  warnings: string[];
  model: string | null;
}
