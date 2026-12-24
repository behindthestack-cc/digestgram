// A selection's warnings, its badge, and the one quiet line about a few posts without an answer.

import React from 'react';
import { Pill } from '../ui';
import { AskAgain } from '../selection/AskAgain';
import { PART_STATE_WORDS } from '../names';
import { countWords } from '../../shared/words';
import { isQuiet, warningsFor, type Warning } from '../../shared/warnings';
import { jevWasOff } from '../../shared/verdicts';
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

export function selectionWarnings(s: Judged & { snapshot?: SelectionSnapshot | null }, collection: PartState): Warning[] {
  if (s.status === 'being_made') return [];
  const warnings = warningsFor({
    ...s.stages,
    brokeOff: brokeOffOf(s),
    collectionIncomplete: collection === 'incomplete',
    jevOff: jevWasOff(s.snapshot ?? null),
  });
  return s.ofWalkTopic ? warnings.filter((w) => w.kind !== 'keeps_many') : warnings;
}

/** "incomplete" is kept for a filtering that broke off or lost many posts; a few are only counted. */
export function SelectionBadge({ selection: s }: { selection: Judged }) {
  if (quietGap(s)) return <Pill>{countWords(s.stages.withoutAnswer, 'without an answer', 'without an answer')}</Pill>;
  return <Pill tone={s.status === 'finished' ? 'ok' : 'warn'}>{PART_STATE_WORDS[s.status]}</Pill>;
}

export function QuietGap({ selectionId }: { selectionId: string }) {
  return (
    <p className="text-[13px] text-muted">
      Posts without an answer are not drops. <AskAgain selectionId={selectionId} /> to get answers for them.
    </p>
  );
}
