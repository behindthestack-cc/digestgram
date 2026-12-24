// What makes a question to Jev the same, so that a stored answer may be used again. The estimate and
// the job both ask here. How posts are grouped into requests is no part of it.

import { JEV_WORDING, sentText, topicState } from '../pipeline/jev.js';
import type { FilterBrief } from '../pipeline/brief.js';
import type { SelectionSnapshot } from '../snapshot.js';
import { valueOf } from '../../shared/selectionSettings.js';

/** Everything of a question except the post. */
export interface AskContext {
  brief: FilterBrief;
  model: string;
  wording: number;
  askKind: boolean;
  maxCharsPerPost: number;
}

/** The whole question about one post: equal strings mean the same question. */
export function questionOf(post: { channel: string; text: string }, context: AskContext): string {
  const { digest_topic, excluded_from_digest } = topicState(context.brief);
  return JSON.stringify([
    context.model,
    context.wording,
    context.askKind,
    digest_topic,
    excluded_from_digest,
    post.channel,
    sentText(post.text, context.maxCharsPerPost),
  ]);
}

const recordedValue = <T>(v: Parameters<typeof valueOf<T>>[0]): T | undefined => (v?.origin === 'recorded' ? v.recorded : undefined);

/**
 * The context the answers of a selection were given under; null unless every part of it was
 * recorded, because a reconstructed or unknown part doesn't make two questions the same.
 */
export function recordedContext(snapshot: SelectionSnapshot | null): AskContext | null {
  if (!snapshot) return null;
  const topicStatement = recordedValue(snapshot.criteria.topicStatement);
  const coverage = recordedValue(snapshot.criteria.coverage);
  const filterRules = recordedValue(snapshot.criteria.filterRules);
  const model = recordedValue(snapshot.jev.model);
  const wording = recordedValue(snapshot.wording);
  const askKind = recordedValue(snapshot.jev.askKind);
  const maxCharsPerPost = recordedValue(snapshot.jev.maxCharsPerPost);
  // With Jev off every post was kept unasked: there are no answers.
  if (recordedValue(snapshot.jev.enabled) !== true) return null;
  if (
    topicStatement === undefined ||
    coverage === undefined ||
    filterRules === undefined ||
    model === undefined ||
    wording === undefined ||
    askKind === undefined ||
    maxCharsPerPost === undefined
  ) {
    return null;
  }
  return { brief: { topicStatement, coverage, filterRules }, model, wording, askKind, maxCharsPerPost };
}

/** The context of a question asked now. */
export const askedNow = (context: Omit<AskContext, 'wording'>): AskContext => ({ ...context, wording: JEV_WORDING });
