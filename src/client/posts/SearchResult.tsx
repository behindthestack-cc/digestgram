// What a search found: how many posts, and what the selection did with them.

import React from 'react';
import { formatNumber } from '../ui';
import { reasonWords } from '../../shared/reasons';
import { isWithoutAnswer } from '../../shared/verdicts';
import type { PostCounts } from '../../shared/postPages';

/** `total` is of the list below, `counts.matching` of all matching posts. */
export function SearchResult({ total, counts }: { total: number; counts: PostCounts }) {
  const { matching } = counts;
  const found = matching ? matching.stages.read : total;
  const dropped = matching ? matching.stages.droppedByPrefilter + matching.stages.droppedByJev : 0;
  const reasons = matching ? matching.reasons.filter((r) => !isWithoutAnswer(r.reason)) : [];
  return (
    <div className="border-b border-rule bg-[#faf8f4] px-5 py-3 text-[12.5px] leading-relaxed text-muted" role="status">
      <p>
        <span className="font-medium text-ink">
          {formatNumber(found)} {found === 1 ? 'post matches' : 'posts match'}
        </span>
        {matching
          ? `: ${formatNumber(matching.stages.kept)} kept · ${formatNumber(dropped)} dropped · ${formatNumber(matching.stages.withoutAnswer)} without an answer`
          : ''}
        {total !== found ? `. The filters for stage and reason show ${formatNumber(total)} of them.` : ''}
      </p>
      {reasons.length > 0 ? (
        <p className="break-words">
          Why they were dropped: {reasons.map((r) => `${reasonWords(r.reason)} ${formatNumber(r.count)}`).join(' · ')}
        </p>
      ) : null}
    </div>
  );
}
