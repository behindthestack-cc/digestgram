// What a search found: how many posts, and what the selection did with them.

import React from 'react';
import { formatNumber } from '../ui';
import { reasonWords } from '../../shared/reasons';
import { isWithoutAnswer } from '../../shared/verdicts';
import type { PostCounts } from '../../shared/postPages';

/** `counts` are of the matching posts: the server counts them within the search. */
export function SearchResult({ total, counts }: { total: number; counts: PostCounts }) {
  const { stages } = counts;
  // The stages are counted without the stage filter, so that the other stages stay visible.
  const matching = stages ? stages.read : total;
  const dropped = stages ? stages.droppedByPrefilter + stages.droppedByJev : 0;
  const reasons = counts.reasons.filter((r) => !isWithoutAnswer(r.reason));
  return (
    <div className="border-b border-rule bg-[#faf8f4] px-5 py-3 text-[12.5px] leading-relaxed text-muted" role="status">
      <p>
        <span className="font-medium text-ink">
          {formatNumber(matching)} {matching === 1 ? 'post matches' : 'posts match'}
        </span>
        {stages
          ? `: ${formatNumber(stages.kept)} kept · ${formatNumber(dropped)} dropped · ${formatNumber(stages.withoutAnswer)} without an answer`
          : ''}
        {stages && total !== matching ? `. The stage filter shows ${formatNumber(total)} of them.` : ''}
      </p>
      {reasons.length > 0 ? (
        <p className="break-words">
          Why they were dropped: {reasons.map((r) => `${reasonWords(r.reason)} ${formatNumber(r.count)}`).join(' · ')}
        </p>
      ) : null}
    </div>
  );
}
