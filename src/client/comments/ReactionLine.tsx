// The numbers of many comments put together, as a set and each of its channels show them.

import React from 'react';
import { formatNumber } from '../ui';
import { reactionParts, type Reaction } from '../../shared/commentNumbers';
import { countWords } from '../../shared/words';
import { partWords } from './words';

export function ReactionLine({ reaction: r, posts }: { reaction: Reaction; posts: number }) {
  const parts = reactionParts(r);
  if (r.judged === 0) return <p className="text-[12.5px] text-muted">No comment judged.</p>;
  // Beside percentages, how few the ones that take a side can be; never as a share of each other.
  const counts = parts.some((p) => p.key !== 'hostile' && p.percent !== null)
    ? `: ${[`${formatNumber(r.support)} for`, `${formatNumber(r.oppose)} against`, ...(r.unsure ? [`${formatNumber(r.unsure)} unsure`] : [])].join(', ')}`
    : '';
  return (
    <>
      <p className="text-[14px] font-semibold text-ink">{parts.map(partWords).join(' · ')}</p>
      <p className="text-[12.5px] text-muted">
        From {countWords(r.judged, 'judged comment')} under {countWords(posts, 'post')}
        {counts}
      </p>
    </>
  );
}
