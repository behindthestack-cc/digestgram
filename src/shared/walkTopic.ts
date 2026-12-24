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
