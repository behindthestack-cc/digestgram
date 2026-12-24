// Which warnings a selection has: its pages show them and its export's method note says them.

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
}

const brokeOffOf = (s: Judged) => s.brokeOff ?? s.status === 'incomplete';

export const quietGap = (s: Judged): boolean => s.status !== 'being_made' && isQuiet({ ...s.stages, brokeOff: brokeOffOf(s) });

export function selectionWarnings(s: Judged & { snapshot?: SelectionSnapshot | null; fromFindings?: object }, collection: PartState): Warning[] {
  if (s.status === 'being_made') return [];
  const warnings = warningsFor({
    ...s.stages,
    brokeOff: brokeOffOf(s),
    collectionIncomplete: collection === 'incomplete',
    jevOff: jevWasOff(s.snapshot ?? null),
    relevanceThreshold: valueOf(s.snapshot?.thresholds.relevanceThreshold),
  });
  // One chosen from findings has no thresholds or criteria that could have kept too little or too much (#113).
  if (s.fromFindings) return warnings.filter((w) => w.kind === 'incomplete_collection');
  return s.ofWalkTopic ? warnings.filter((w) => w.kind !== 'keeps_many') : warnings;
}
