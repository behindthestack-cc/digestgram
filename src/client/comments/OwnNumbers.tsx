// The numbers of one question of the user under a post: shares of those with an answer, each a
// button that shows the comments behind it.

import React from 'react';
import { formatNumber } from '../ui';
import { shares, type OwnTally } from '../../shared/commentNumbers';
import type { SetQuestion } from '../../shared/commentQuestions';
import type { ShownBy } from '../../shared/comments';
import { beforeAnswer } from './words';

export function OwnNumbers({
  question,
  tally,
  button,
}: {
  question: SetQuestion;
  tally: OwnTally | undefined;
  button: (by: ShownBy, words: React.ReactNode, strong?: boolean) => React.ReactNode;
}) {
  if (!tally || tally.answered + tally.without === 0) return null;
  const counts = question.values.map((v) => tally.counts[v.key] ?? 0);
  const percent = shares(counts);
  const parts = question.values.flatMap((v, i) => (counts[i]! > 0 ? [{ ...v, count: counts[i]!, percent: percent?.[i] ?? null }] : []));
  return (
    <p className="[overflow-wrap:anywhere]">
      <bdi className="text-ink">{question.words}</bdi>
      {beforeAnswer(question.words)}
      {parts.map((part, i) => (
        <React.Fragment key={part.key}>
          {i > 0 ? ' · ' : null}
          {button(
            `q:${question.id}:${part.key}`,
            <>
              {part.percent === null ? formatNumber(part.count) : `${part.percent === 0 ? 'under 1' : part.percent}%`} <bdi>{part.words}</bdi>
            </>,
          )}
        </React.Fragment>
      ))}
      {percent ? `, of ${formatNumber(tally.answered)}` : ''}
      {tally.without > 0 ? (
        <>
          {parts.length ? ' · ' : null}
          {button(`q:${question.id}:without`, `${formatNumber(tally.without)} without an answer`, false)}
        </>
      ) : null}
    </p>
  );
}
