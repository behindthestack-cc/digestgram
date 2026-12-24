// A selection's warnings, its badge, and the one quiet line about a few posts without an answer.

import React from 'react';
import { Pill } from '../ui';
import { AskAgain } from '../selection/AskAgain';
import { PART_STATE_WORDS } from '../names';
import { countWords } from '../../shared/words';
import { isQuiet, warningsFor, type Warning } from '../../shared/warnings';
import { jevWasOff } from '../../shared/verdicts';
import { valueOf } from '../../shared/snapshotValue';
import type { PartState } from '../../shared/collections';
import type { StageCounts } from '../../shared/postPages';
import type { SelectionSnapshot } from '../../server/snapshot';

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

/** "incomplete" is kept for a filtering that broke off or lost many posts; of a few, `QuietGap` says how many. */
export function SelectionBadge({ selection: s }: { selection: Judged }) {
  return quietGap(s) ? null : <Pill tone={s.status === 'finished' ? 'ok' : 'warn'}>{PART_STATE_WORDS[s.status]}</Pill>;
}

/** The sentence about a few posts without an answer; nothing where a warning or a badge says more. */
export function QuietGap({ selection: s }: { selection: Judged & { id: string } }) {
  if (!quietGap(s)) return null;
  return (
    <p className="text-[13px] text-muted">
      {countWords(s.stages.withoutAnswer, 'post has', 'posts have')} no answer. {s.stages.withoutAnswer === 1 ? 'It is not a drop' : 'They are not drops'}.{' '}
      <AskAgain selectionId={s.id} />
    </p>
  );
}
