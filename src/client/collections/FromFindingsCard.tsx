// What a selection chosen from findings was chosen from, in the place of the criteria (#113).

import React from 'react';
import { Card, CardHeader } from '../ui';
import { countWords } from '../../shared/words';
import type { SelectionSummary } from '../../shared/collections';

export function FromFindingsCard({ from }: { from: NonNullable<SelectionSummary['fromFindings']> }) {
  return (
    <Card>
      <CardHeader title="Chosen from findings" />
      <div className="space-y-2 p-5 text-[13px] break-words text-ink [overflow-wrap:anywhere]">
        <p>
          The posts of {countWords(from.findings, from.chosen === 'marked' ? 'marked finding' : 'finding')} of the question{' '}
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
        {from.excludedLeftOut > 0 ? (
          <p className="text-muted">{countWords(from.excludedLeftOut, 'excluded finding was', 'excluded findings were')} left out.</p>
        ) : null}
        {from.withoutPost > 0 ? (
          <p className="text-muted">
            {countWords(from.withoutPost, 'finding', 'findings')} named no post and {from.withoutPost === 1 ? 'was' : 'were'} left out.
          </p>
        ) : null}
      </div>
    </Card>
  );
}
