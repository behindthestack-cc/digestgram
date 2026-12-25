// What a selection made of a group of two collections compared holds, in the place of the criteria (#163).

import React from 'react';
import { Card, CardHeader } from '../ui';
import { GONE_WORDS, deletedWords, fromChangesWords } from '../../shared/changes';
import type { SelectionSummary } from '../../shared/collections';

export function FromChangesCard({ from }: { from: NonNullable<SelectionSummary['fromChanges']> }) {
  const deleted = deletedWords(from.deleted);
  return (
    <Card>
      <CardHeader title="From a comparison of two collections" />
      <div className="space-y-2 p-5 text-[13px] break-words text-ink [overflow-wrap:anywhere]">
        <p>{fromChangesWords(from)}</p>
        {from.group === 'gone' ? <p className="text-muted">{GONE_WORDS}</p> : null}
        {deleted ? <p className="text-muted">{deleted}</p> : null}
      </div>
    </Card>
  );
}
