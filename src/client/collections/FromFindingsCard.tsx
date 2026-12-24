// What a selection chosen from findings was chosen from, in the place of the criteria (#113).

import React from 'react';
import { Card, CardHeader } from '../ui';
import { chosenFromWords, leftOutWords } from '../../shared/madeFrom';
import type { SelectionSummary } from '../../shared/collections';

export function FromFindingsCard({ from }: { from: NonNullable<SelectionSummary['fromFindings']> }) {
  return (
    <Card>
      <CardHeader title="Chosen from findings" />
      <div className="space-y-2 p-5 text-[13px] break-words text-ink [overflow-wrap:anywhere]">
        <p>
          {chosenFromWords(from)}
          {from.deleted ? (
            <>
              “<bdi>{from.question}</bdi>”, which was deleted.
            </>
          ) : (
            <>
              <a className="text-accent underline" href={`#/analysis/${from.analysisId}`}>
                “<bdi>{from.question}</bdi>”
              </a>
              .
            </>
          )}
        </p>
        {from.filterWords ? (
          <p>
            Filter: <bdi>{from.filterWords}</bdi>
          </p>
        ) : null}
        {leftOutWords(from).map((words) => (
          <p key={words} className="text-muted">
            {words}
          </p>
        ))}
      </div>
    </Card>
  );
}
