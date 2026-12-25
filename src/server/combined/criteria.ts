// What a request says that a selection asked of its posts. A combined selection asked nothing itself:
// it gives the operation and what both sides asked, never empty criteria (#160).

import { writerTopic } from '../../shared/combine.js';
import { combinationOf } from '../../shared/madeFrom.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { SelectionSnapshot } from '../snapshot.js';

/** Each is left out where nobody knows it. */
export interface AskedCriteria {
  topicStatement?: string;
  coverage?: string[];
  filterRules?: string[];
}

export function criteriaOfSelection(snapshot: SelectionSnapshot | null): AskedCriteria {
  const combination = combinationOf(snapshot);
  if (combination) return { topicStatement: writerTopic(combination), coverage: [], filterRules: [] };
  return {
    topicStatement: valueOf(snapshot?.criteria.topicStatement),
    coverage: valueOf(snapshot?.criteria.coverage),
    filterRules: valueOf(snapshot?.criteria.filterRules),
  };
}
