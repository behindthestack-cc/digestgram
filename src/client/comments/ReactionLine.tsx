// The numbers of many comments put together, as a set and each of its channels show them.

import React from 'react';
import { formatNumber } from '../ui';
import { reactionParts, type OwnTally, type Reaction } from '../../shared/commentNumbers';
import type { SetQuestion } from '../../shared/commentQuestions';
import { countWords } from '../../shared/words';
import { OwnNumbers } from './OwnNumbers';
import { partWords } from './words';

export function ReactionLine({
  reaction: r,
  posts,
  own,
  questions,
}: {
  reaction: Reaction;
  posts: number;
  /** The answers to the set's questions over the same comments. */
  own: OwnTally[];
  questions: SetQuestion[];
}) {
  const parts = reactionParts(r);
  if (r.judged === 0) return <p className="text-[12.5px] text-muted">No comment judged.</p>;
  // Beside percentages, how few the ones that take a side can be; never as a share of each other.
  const counts = parts.some((p) => p.key !== 'hostile' && p.percent !== null)
    ? `: ${[`${formatNumber(r.support)} for`, `${formatNumber(r.oppose)} against`, ...(r.unsure ? [`${formatNumber(r.unsure)} unsure`] : [])].join(', ')}`
    : '';
  return (
    <>
      <p className="text-[14px] font-semibold text-ink">
        {parts.map((part, i) => (
          <React.Fragment key={part.key}>
            {i > 0 ? ' · ' : null}
            <span className={part.key === 'unsure' ? 'font-normal text-muted' : undefined}>{partWords(part)}</span>
          </React.Fragment>
        ))}
      </p>
      <p className="text-[12.5px] text-muted">
        From {countWords(r.judged, 'judged comment')} under {countWords(posts, 'post')}
        {counts}
      </p>
      <div className="text-[12.5px] text-muted">
        {questions.map((q) => (
          // Numbers of many posts have no list of comments behind them.
          <OwnNumbers key={q.id} question={q} tally={own.find((t) => t.id === q.id)} button={(by, words) => <span key={by}>{words}</span>} />
        ))}
      </div>
    </>
  );
}
