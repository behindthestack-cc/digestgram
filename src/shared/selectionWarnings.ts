// Which warnings a selection has: its pages show them and its export's method note says them.

import { hasIncompleteSide, type Combination } from './combine.js';
import { isQuiet, warningsFor, type Warning } from './warnings.js';
import { jevWasOff } from './verdicts.js';
import { valueOf } from './snapshotValue.js';
import type { PartState } from './collections.js';
import type { StageCounts } from './postPages.js';
import type { SelectionSnapshot } from '../server/snapshot.js';

export interface Judged {
  status: PartState;
  brokeOff?: boolean;
  ofWalkTopic?: true;
  stages: StageCounts;
  /** Of a selection of a merged collection (#159). */
  collection?: { incompleteParts?: string[] };
}

const brokeOffOf = (s: Judged) => s.brokeOff ?? s.status === 'incomplete';

export const quietGap = (s: Judged): boolean => s.status !== 'being_made' && isQuiet({ ...s.stages, brokeOff: brokeOffOf(s) });

type Warned = Judged & { snapshot?: SelectionSnapshot | null; fromFindings?: object; fromChanges?: object; combination?: Combination };

export function selectionWarnings(s: Warned, collection: PartState): Warning[] {
  if (s.status === 'being_made') return [];
  const warnings = warningsFor({
    ...s.stages,
    brokeOff: brokeOffOf(s),
    collectionIncomplete: collection === 'incomplete',
    incompleteParts: s.collection?.incompleteParts,
    jevOff: jevWasOff(s.snapshot ?? null),
    relevanceThreshold: valueOf(s.snapshot?.thresholds.relevanceThreshold),
  });
  // One chosen from findings, combined or made of a comparison has no thresholds or criteria that could have kept too little or too much (#113).
  if (s.fromFindings || s.fromChanges || s.combination) return warnings.filter((w) => w.kind === 'incomplete_collection');
  return s.ofWalkTopic ? warnings.filter((w) => w.kind !== 'keeps_many') : warnings;
}

/**
 * One warning for a result whose posts may not be all there were: its selection has posts without an
 * answer, or its collection's walk didn't finish. What to do about it is on the selection's page.
 */
export function incompleteWarning(s: Warned, collection: PartState): Warning | null {
  const gaps = selectionWarnings(s, collection)
    // One that broke off after every post was judged lacks none.
    .filter((w) => w.kind !== 'broke_off' || s.stages.withoutAnswer > 0)
    .flatMap((w) => (w.kind === 'incomplete_collection' && s.collection?.incompleteParts?.length ? 'a part that was merged was incomplete' : (GAP_WORDS[w.kind] ?? [])));
  const combined = Boolean(s.combination && hasIncompleteSide(s.combination));
  if (gaps.length === 0 && !combined) return null;
  const behind = 'one of the two it was combined from was incomplete';
  return {
    kind: 'incomplete_input',
    title: 'Posts may be missing from this result',
    unusual: gaps.length
      ? `It was made from a selection where ${gaps.join(' and ')}.${combined ? ` It is a combined one, and ${behind}.` : ''}`
      : `It was made from a combined selection, and ${behind}.`,
    meaning: 'What isn’t here wasn’t read, so it can’t be said that nobody wrote it.',
    tryThis: 'The selection’s page says how to get them; then make this result again from the new selection.',
    button: 'Open the selection',
    step: 'open_selection',
  };
}

const GAP_WORDS: Partial<Record<Warning['kind'], string>> = {
  broke_off: 'the filtering didn’t run to its end',
  no_answer: 'many posts got no answer from Jev',
  incomplete_collection: 'the walk that read the posts didn’t finish',
};
