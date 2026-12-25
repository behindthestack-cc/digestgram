// The filters of a list of posts. Each choice shows how many posts it would give.

import React from 'react';
import { Button, Field, Input, Select, formatNumber } from '../ui';
import { reasonWords } from '../../shared/reasons';
import {
  CHOSEN_STAGE_WORDS,
  COMBINED_STAGE_WORDS,
  type Unjudged,
  CHANGES_STAGE_WORDS,
  COMPARE_GROUPS,
  GROUP_COUNT_KEY,
  POST_STAGES,
  STAGE_COUNT_KEY,
  STAGE_WORDS,
  type CompareGroup,
  type FilterCounts,
  type PostFilter,
  type PostStage,
} from '../../shared/postPages';
import { groupWords } from '../compare/words';
import { SearchBox } from './SearchBox';
import { OriginFilter } from './OriginFilter';
import { RepeatLines } from './RepeatLines';

export { CHOSEN_STAGE_WORDS, STAGE_WORDS };

/**
 * A day of the date inputs as the first or last second of it, in the reader's time. While a year is
 * typed the input gives years such as 0020; the server takes no time before 1970.
 */
const toSeconds = (day: string, end: boolean): number | undefined => {
  const ms = new Date(`${day}T${end ? '23:59:59' : '00:00:00'}`).getTime();
  return Number.isNaN(ms) ? undefined : Math.max(0, Math.floor(ms / 1000));
};

/** Keeps the browser from taking a year of more than four digits. */
const LAST_DAY = '9999-12-31';

/** A title between marks that keep its direction from reordering what stands beside it; an option takes no markup. */
const isolated = (title: string): string => `\u2068${title}\u2069`;

export interface FilterState extends PostFilter {
  fromDay?: string;
  toDay?: string;
}

export const filterOfDays = (f: FilterState): PostFilter => ({
  q: f.q,
  stage: f.stage,
  group: f.group,
  reason: f.reason,
  channel: f.channel,
  origin: f.origin,
  from: f.fromDay ? toSeconds(f.fromDay, false) : undefined,
  to: f.toDay ? toSeconds(f.toDay, true) : undefined,
});

export function PostFilters({
  filter,
  counts,
  names,
  chosen = false,
  onChange,
}: {
  /** Of a selection chosen from findings (#113) or combined (#160). */
  chosen?: Unjudged;
  filter: FilterState;
  counts: FilterCounts | null;
  names?: [string, string];
  onChange: (next: FilterState) => void;
}) {
  const set = (patch: FilterState) => onChange({ ...filter, ...patch });
  const stages = counts?.stages;
  const groups = counts?.groups;
  return (
    <div className="grid grid-cols-1 gap-3 border-b border-rule px-5 py-4 sm:grid-cols-2 lg:grid-cols-3">
      <div className="sm:col-span-2 lg:col-span-3">
        <SearchBox value={filter.q ?? ''} onSearch={(q) => set({ q: q || undefined })} />
      </div>
      {groups && names ? (
        <Field label="Group">
          <Select value={filter.group ?? ''} onChange={(e) => set({ group: (e.target.value || undefined) as CompareGroup | undefined })}>
            <option value="">all posts ({formatNumber(groups.read)})</option>
            {COMPARE_GROUPS.map((g) => (
              <option key={g} value={g}>
                {groupWords(g, names, true)} ({formatNumber(groups[GROUP_COUNT_KEY[g]])})
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      {stages ? (
        <Field label="Stage">
          <Select value={filter.stage ?? ''} onChange={(e) => set({ stage: (e.target.value || undefined) as PostStage | undefined })}>
            <option value="">all posts ({formatNumber(stages.read)})</option>
            {(chosen ? (['kept', 'dropped_jev'] as const) : POST_STAGES).map((s) => (
              <option key={s} value={s}>
                {chosen ? (chosen === 'combined' ? COMBINED_STAGE_WORDS : chosen === 'changes' ? CHANGES_STAGE_WORDS : CHOSEN_STAGE_WORDS)[s as 'kept'] : STAGE_WORDS[s]} ({formatNumber(stages[STAGE_COUNT_KEY[s]])})
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      {/* Of chosen posts, the stage says all that the reason would. */}
      {counts && (stages || groups) && !chosen ? (
        <Field label="Reason">
          <Select value={filter.reason ?? ''} onChange={(e) => set({ reason: e.target.value || undefined })}>
            <option value="">any reason</option>
            {counts.reasons.map((r) => (
              <option key={r.reason} value={r.reason}>
                {reasonWords(r.reason)} ({formatNumber(r.count)})
              </option>
            ))}
            {filter.reason && !counts.reasons.some((r) => r.reason === filter.reason) ? (
              <option value={filter.reason}>{reasonWords(filter.reason)} (0)</option>
            ) : null}
          </Select>
        </Field>
      ) : null}
      <Field label="Channel">
        <Select value={filter.channel ?? ''} onChange={(e) => set({ channel: e.target.value || undefined })}>
          <option value="">all channels</option>
          {(counts?.channels ?? []).map((c) => (
            <option key={c.tgId} value={c.tgId}>
              {isolated(c.title)} ({formatNumber(c.count)})
            </option>
          ))}
          {filter.channel && !counts?.channels.some((c) => c.tgId === filter.channel) ? (
            <option value={filter.channel}>this channel (0)</option>
          ) : null}
        </Select>
      </Field>
      {counts?.origins ? <OriginFilter value={filter.origin} counts={counts.origins} onChange={(origin) => set({ origin })} /> : null}
      <Field label="From day">
        <Input type="date" max={LAST_DAY} value={filter.fromDay ?? ''} onChange={(e) => set({ fromDay: e.target.value || undefined })} />
      </Field>
      <Field label="To day">
        <Input type="date" max={LAST_DAY} value={filter.toDay ?? ''} onChange={(e) => set({ toDay: e.target.value || undefined })} />
      </Field>
      {counts?.originRepeats && counts.origins ? (
        <div className="col-span-full">
          <RepeatLines names={counts.origins.map((o) => o.name)} repeats={counts.originRepeats} />
        </div>
      ) : null}
      {Object.values(filter).some(Boolean) ? (
        <div className="flex items-end">
          <Button size="sm" variant="ghost" onClick={() => onChange({})}>
            Clear filters
          </Button>
        </div>
      ) : null}
    </div>
  );
}
