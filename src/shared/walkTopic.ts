// The walk topic of a project: where its walk goes, when that is broader than its selection criteria.

import { cleaned } from './brief.js';

/** It has no filter rules of its own: rules that drop what isn't about something are what would make a walk narrow. */
export interface WalkTopic {
  topicStatement: string;
  /** Ranked, most important first. */
  coverage: string[];
}

/** What is stored of a walk topic: its blanks dropped; null when nothing is left, which is no walk topic. */
export function walkTopicToSave(topic: WalkTopic | null | undefined): WalkTopic | null {
  if (!topic) return null;
  const saved = { topicStatement: topic.topicStatement.trim(), coverage: cleaned(topic.coverage) };
  return saved.topicStatement || saved.coverage.length ? saved : null;
}

/**
 * What the second question of "Run now" costs, as far as it can be told before the start, and what
 * the figure rests on. A new walk reads other posts, so it is never more than an expectation.
 */
export type WalkTopicCost = {
  model: string;
  /** The posts the figure is for. */
  posts: number;
  /** Null when the model's price isn't known. */
  costUsd: number | null;
} & (
  | { basis: 'last_run'; /** When that run was started. */ runAt: string }
  /** No run to go by: posts that are each as long as the text Jev reads of one, in Latin letters. */
  | { basis: 'longest_posts'; charsPerPost: number }
);

/** What the planner answers when asked for a walk topic of its own: null when the subject isn't clearly narrower. */
export interface WalkTopicSuggestion {
  walkTopic: WalkTopic | null;
  costUsd: number;
  subscriptionTokens?: number;
}
