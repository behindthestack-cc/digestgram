// What a request says that a selection asked of its posts. A combined selection asked nothing itself:
// it gives the operation and what both sides asked, never empty criteria (#160).

import { writerTopic, type Combination, type SideMadeBy } from '../../shared/combine.js';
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

/** What the sides that posts can be of asked, one after the other, as if one selection had asked it. */
function askedBySides({ operation, sides }: Combination): Required<AskedCriteria>[] {
  const from = operation === 'first_not_second' || operation === 'only_first' ? sides.slice(0, 1) : operation === 'only_second' ? sides.slice(1) : sides;
  return from.flatMap(({ madeBy }) => askedBy(madeBy));
}

function askedBy(by: SideMadeBy): Required<AskedCriteria>[] {
  if (by.kind === 'combined') return askedBySides(by.combination);
  if (by.kind === 'findings') return [{ topicStatement: by.from.question, coverage: [], filterRules: [] }];
  if (by.kind === 'changes') return [{ topicStatement: `${CHANGES_TOPIC_START}${fromChangesWords(by.from)}`, coverage: [], filterRules: [] }];
  return [{ topicStatement: valueOf(by.topicStatement) ?? '', coverage: valueOf(by.coverage) ?? [], filterRules: valueOf(by.filterRules) ?? [] }];
}

/** The same where the models are told nothing of origins (#162): no name of a side, and not that there are two. */
export function criteriaWithoutSides(snapshot: SelectionSnapshot | null): AskedCriteria {
  const combination = combinationOf(snapshot);
  if (!combination) return criteriaOfSelection(snapshot);
  const asked = askedBySides(combination);
  const each = (values: string[]) => [...new Set(values.filter((v) => v.trim()))];
  return {
    topicStatement: each(asked.map((a) => a.topicStatement)).join('\n'),
    coverage: each(asked.flatMap((a) => a.coverage)),
    filterRules: each(asked.flatMap((a) => a.filterRules)),
  };
}
