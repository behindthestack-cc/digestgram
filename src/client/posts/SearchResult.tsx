// What a search found: how many posts, and what the selection, or the two compared, did with them.

import type { Unjudged } from '../../shared/postPages';
import React from 'react';
import { formatNumber } from '../ui';
import { reasonWords } from '../../shared/reasons';
import { isWithoutAnswer } from '../../shared/verdicts';
import type { FilterCounts, PostOutcomes } from '../../shared/postPages';

/** How many posts match the search, also those that the filters for stage, group and reason hide. */
export function matchingPosts({ total, counts: { matching } }: { total: number; counts: FilterCounts }): number {
  return (matching?.stages ?? matching?.groups)?.read ?? total;
}

function outcomeWords({ stages, groups }: PostOutcomes, chosen: Unjudged): string {
  if (stages && chosen === 'changes') return `${formatNumber(stages.kept)} in the group · ${formatNumber(stages.droppedByJev)} not in it`;
  if (stages && chosen === 'combined') return `${formatNumber(stages.kept)} in the combination · ${formatNumber(stages.droppedByJev)} not in it`;
  if (stages && chosen) return `${formatNumber(stages.kept)} chosen from findings · ${formatNumber(stages.droppedByJev)} not among them`;
  const parts: [number, string][] = stages
    ? [
        [stages.kept, 'kept'],
        [stages.droppedByPrefilter + stages.droppedByJev, 'dropped'],
        [stages.withoutAnswer, 'without an answer'],
      ]
    : groups
      ? [
          [groups.both, 'in both'],
          [groups.onlyFirst, 'only in the first'],
          [groups.onlySecond, 'only in the second'],
          [groups.withoutAnswer, 'without an answer in at least one'],
          [groups.neither, 'in neither'],
        ]
      : [];
  return parts.map(([n, words]) => `${formatNumber(n)} ${words}`).join(' · ');
}

/** `total` is of the list below, `counts.matching` of all matching posts, `chosen` of a selection chosen from findings (#113). */
export function SearchResult({ total, counts, chosen = false }: { total: number; counts: FilterCounts; chosen?: Unjudged }) {
  const { matching } = counts;
  const found = matchingPosts({ total, counts });
  // Of two selections, a reason can be of either, so the reasons don't add up to the posts left out.
  const reasons = matching?.stages && !chosen ? matching.reasons.filter((r) => !isWithoutAnswer(r.reason)) : [];
  return (
    <div className="border-b border-rule bg-[#faf8f4] px-5 py-3 text-[12.5px] leading-relaxed text-muted" role="status">
      <p>
        <span className="font-medium text-ink">
          {formatNumber(found)} {found === 1 ? 'post matches' : 'posts match'}
        </span>
        {matching ? `: ${outcomeWords(matching, chosen)}` : ''}
        {total !== found ? `. The ${chosen ? 'filter for stage shows' : `filters for ${matching?.groups ? 'group' : 'stage'} and reason show`} ${formatNumber(total)} of them.` : ''}
      </p>
      {reasons.length > 0 ? (
        <p className="break-words">
          Why they were dropped: {reasons.map((r) => `${reasonWords(r.reason)} ${formatNumber(r.count)}`).join(' · ')}
        </p>
      ) : null}
    </div>
  );
}
