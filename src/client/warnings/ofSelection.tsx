// A selection's warnings, its badge, and the one quiet line about a few posts without an answer.

import React from 'react';
import { Pill } from '../ui';
import { AskAgain } from '../selection/AskAgain';
import { PART_STATE_WORDS } from '../names';
import { countWords } from '../../shared/words';
import { quietGap, selectionWarnings, type Judged } from '../../shared/selectionWarnings';

export { quietGap, selectionWarnings, type Judged };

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
