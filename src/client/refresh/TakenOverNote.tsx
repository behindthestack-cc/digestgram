import React from 'react';
import { Callout } from '../ui';
import { takenOverSentence } from '../../shared/analysisWords';
import { countWords } from '../../shared/words';
import type { AnalysisView } from '../../shared/questions';

/** That part of this reading is of another day and another run (#161), and what stayed excluded. */
export function TakenOverNote({ analysis: a }: { analysis: AnalysisView }) {
  return (
    <Callout tone="accent">
      {a.takenOver!.map((t) => (
        <p key={`${t.from}${t.readAt}`}>{takenOverSentence(t)}</p>
      ))}
      {a.excluded > 0 ? (
        <p>
          {countWords(a.excluded, 'finding stays', 'findings stay')} excluded by hand. They are marked “excluded” in the findings below, where you
          can take them back.
        </p>
      ) : null}
    </Callout>
  );
}
