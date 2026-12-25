// What a request says that a selection asked of its posts. A combined selection asked nothing itself:
// it gives the operation and what both sides asked, never empty criteria (#160).

import { writerTopic } from '../../shared/combine.js';
import { changesOf, combinationOf } from '../../shared/madeFrom.js';
import { fromChangesWords } from '../../shared/changes.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { SelectionSnapshot } from '../snapshot.js';

/** How the topic of a group of a comparison begins (#163). */
export const CHANGES_TOPIC_START = 'Posts picked from a comparison of two collections of one investigation. ';

/** Each is left out where nobody knows it. */
export interface AskedCriteria {
  topicStatement?: string;
  coverage?: string[];
  filterRules?: string[];
}

export function criteriaOfSelection(snapshot: SelectionSnapshot | null): AskedCriteria {
  const combination = combinationOf(snapshot);
  if (combination) return { topicStatement: writerTopic(combination), coverage: [], filterRules: [] };
  const changes = changesOf(snapshot);
  if (changes) return { topicStatement: `${CHANGES_TOPIC_START}${fromChangesWords(changes)}`, coverage: [], filterRules: [] };
  return {
    topicStatement: valueOf(snapshot?.criteria.topicStatement),
    coverage: valueOf(snapshot?.criteria.coverage),
    filterRules: valueOf(snapshot?.criteria.filterRules),
  };
}
