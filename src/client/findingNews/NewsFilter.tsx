import React from 'react';
import { Select } from '../ui';
import { BothVersions } from './BothVersions';
import { hasVersions, markWords, NEWS_GROUPS, NEWS_WORDS, type NewsGroup, type NewsView } from '../../shared/findingNews';

/** The column of the table of findings, filled by code. */
export const newsColumn = (analysisId: string, view: NewsView): Record<number, { words: string; more?: React.ReactNode }> =>
  Object.fromEntries(
    Object.entries(view.marks).map(([number, mark]) => [
      number,
      {
        words: markWords(mark),
        more: hasVersions(mark.group) ? <BothVersions analysisId={analysisId} since={view.since.id} of="now" number={Number(number)} /> : undefined,
      },
    ]),
  );

export function NewsFilter({ view, value, onChange }: { view: NewsView; value: NewsGroup | ''; onChange: (group: NewsGroup | '') => void }) {
  const present = new Set(Object.values(view.marks).map((m) => m.group));
  return (
    <label className="flex flex-wrap items-center gap-2 text-[13px] text-ink">
      <span>Since the earlier analysis</span>
      <Select className="!w-auto max-w-full" value={value} onChange={(e) => onChange(e.target.value as NewsGroup | '')}>
        <option value="">all findings</option>
        {NEWS_GROUPS.filter((g) => present.has(g)).map((g) => (
          <option key={g} value={g}>
            {NEWS_WORDS[g]}
          </option>
        ))}
      </Select>
    </label>
  );
}
