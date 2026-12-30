// What the steps of a refresh cost at most, were every post of the old collection new. What an earlier
// step asks isn't counted a second time.

import { postsForJev } from '../db/refresh.js';
import type { FilterBrief } from '../filter/brief.js';
import type { JevSettings } from '../filter/jev.js';
import { estimateAsk, jevPrice } from '../selections/estimate.js';
import { askedNow, questionOf } from '../selections/question.js';
import type { Cost } from '../../shared/refresh.js';
import type { Id } from '../../shared/types.js';

/** Prices requests to Jev one step after the other. */
export function jevCosts() {
  const asked = new Map<string, Set<string>>();
  /** The posts are those that the selection let through, or all of a collection whose selection is gone. */
  return async (collectionId: Id, selectionId: Id | null, brief: FilterBrief, jev: JevSettings): Promise<number | null> => {
    if (!jev.enabled) return 0;
    const question = questionOf({ channel: '', text: '' }, askedNow({ brief, model: jev.model, askKind: jev.askKind, maxCharsPerPost: jev.maxCharsPerPost }));
    const before = asked.get(question) ?? new Set<string>();
    const toAsk = postsForJev(collectionId, selectionId).filter((p) => !before.has(p.key));
    asked.set(question, before);
    toAsk.forEach((p) => before.add(p.key));
    return estimateAsk({ collectionId }, { toAsk, brief, jev, reused: 0, refusedBefore: 0, why: null }, await jevPrice(jev.model)).costUsd;
  };
}

export const plus = (a: number | null, b: number | null): number | null => (a === null || b === null ? null : a + b);

/** How many new posts to reckon with, in those of the old collection. */
export interface NewPosts {
  /** How many times as many posts as then there may be in all: 1, or for a window since then by the time that has passed. */
  times: number;
  /** How many of them are expected to be new: how much of the old window's length has passed since. */
  share: number;
}

/** From what as many posts as then would cost, were all of them new. */
export const costFor = (usd: number | null, { times, share }: NewPosts): Cost =>
  usd === null ? { most: null, expected: null } : { most: usd * Math.max(1, times), expected: usd * share };

/** The tokens of a cost, where there are any. */
export const tokenCost = (most: number, expected: number): Pick<Cost, 'mostTokens' | 'expectedTokens'> =>
  most > 0 ? { mostTokens: Math.round(most), expectedTokens: Math.round(expected) } : {};
