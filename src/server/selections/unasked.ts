// The snapshot of a selection that asked nothing of its posts: one combined from two others (#160) or
// made of a group of a comparison (#163). It says what it was made from; the rest is unknown.

import { recorded, unknown, type SelectionSnapshot } from '../snapshot.js';
import type { FromChanges } from '../../shared/changes.js';
import type { Combination } from '../../shared/combine.js';

export function unaskedSnapshot(madeFrom: Combination | FromChanges): SelectionSnapshot {
  const nothing = <K extends object>(keys: (keyof K)[]) => Object.fromEntries(keys.map((k) => [k, unknown])) as unknown as K;
  return {
    version: 4,
    criteria: { topicStatement: unknown, coverage: unknown, filterRules: unknown },
    thresholds: { relevanceThreshold: unknown, minSignal: unknown },
    dropKinds: unknown,
    wording: unknown,
    startedFrom: recorded(madeFrom),
    prefilter: nothing<SelectionSnapshot['prefilter']>([
      'minTextLength', 'minViews', 'dropForwards', 'dropLinkOnly', 'dropAdPatterns', 'adPatterns', 'nearDuplicateThreshold',
      'languages', 'linkOnlyMinLetters', 'scriptMinLetters', 'scriptMinShare', 'simhashBits', 'shingles', 'languageScripts',
    ]),
    jev: nothing<SelectionSnapshot['jev']>(['enabled', 'model', 'maxCharsPerPost', 'maxPostsPerRequest', 'maxCharsPerRequest', 'askKind']),
  };
}
