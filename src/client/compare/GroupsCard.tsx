// The five groups of two selections, which add up to the posts read. Each opens its list.

import React from 'react';
import { Callout, Card, CardHeader, formatNumber } from '../ui';
import { COMPARE_GROUPS, GROUP_COUNT_KEY, type CompareGroup, type GroupCounts } from '../../shared/postPages';
import { groupWords } from './words';

const HELP: Record<CompareGroup, string> = {
  only_first: 'The first kept it, the second dropped it.',
  only_second: 'The second kept it, the first dropped it.',
  no_answer: 'At least one of the two has no answer, so nobody can say whether they agree. These are not drops.',
  both: 'Both kept it.',
  neither: 'Both left it out.',
};

export function GroupsCard({
  groups,
  names,
  onShow,
}: {
  groups: GroupCounts;
  names: [string, string];
  onShow: (group: CompareGroup) => void;
}) {
  return (
    <Card>
      <CardHeader
        title="Which posts are in each"
        subtitle="A post is “in” a selection when that selection kept it. Every post read is in exactly one row; open one to read its posts."
      />
      <div className="divide-y divide-rule">
        {COMPARE_GROUPS.map((g) => (
          <button
            key={g}
            type="button"
            onClick={() => onShow(g)}
            className="flex w-full cursor-pointer items-start justify-between gap-4 px-5 py-2.5 text-left hover:bg-[#f7f5ef]"
          >
            <span className="min-w-0">
              <span className="block text-[13.5px] break-words text-ink">{groupWords(g, names)}</span>
              <span className="block text-[12px] leading-snug text-muted">{HELP[g]}</span>
            </span>
            <span className="text-[15px] font-semibold text-ink tabular-nums">{formatNumber(groups[GROUP_COUNT_KEY[g]])}</span>
          </button>
        ))}
        <div className="flex items-start justify-between gap-4 px-5 py-2.5">
          <span className="text-[14px] font-semibold text-ink">Posts read</span>
          <span className="text-[15px] font-semibold text-ink tabular-nums">{formatNumber(groups.read)}</span>
        </div>
      </div>
      {groups.withoutAnswer > 0 || (groups.both === 0 && groups.onlyFirst + groups.onlySecond > 0) ? (
        <div className="space-y-2 p-5 pt-3">
          {groups.both === 0 && groups.onlyFirst + groups.onlySecond > 0 ? (
            <Callout tone="warn">No post is in both. Look at what differs above: the two asked for different things.</Callout>
          ) : null}
          {groups.withoutAnswer > 0 ? (
            <Callout tone="warn">
              {formatNumber(groups.withoutAnswer)} post(s) have no answer in at least one of the two: the request failed, Jev refused, or
              the post was never asked. They are not drops.
            </Callout>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
