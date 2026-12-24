// The filter and sorting of the findings: one row on a wide screen and one button on a phone, so that
// the table is what one sees first. Every value says how often it is there under the other filters.

import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Columns3, SlidersHorizontal } from 'lucide-react';
import { Button, Input, Select, cx, formatNumber } from '../ui';
import { isFiltered, NO_FILTER, type Facets, type FindingFilter, type FindingSort, type SortKey } from '../../shared/findingFilter';
import { columnOrder, hideColumn, moveColumn, ORIGINAL, type ColumnView } from './columnView';
import type { Column } from '../../shared/questions';
import type { FindingViewState } from './useFindingView';

/** More channels than this are folded away. */
const SHOWN_CHANNELS = 12;

function Chip({ label, count, on, onClick }: { label: string; count: number; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cx(
        'max-w-full cursor-pointer rounded-full border px-2.5 py-0.5 text-left text-[12.5px] break-words [overflow-wrap:anywhere]',
        on ? 'border-accent bg-accent-soft font-medium text-accent' : 'border-rule bg-card text-ink hover:bg-[#f3f0e9]',
      )}
    >
      <bdi>{label || '—'}</bdi> <span className="text-muted tabular-nums">{formatNumber(count)}</span>
    </button>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="mb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">
        <bdi>{label}</bdi>
      </p>
      <div className="flex flex-wrap items-center gap-1.5">{children}</div>
    </div>
  );
}

function sortOptions(columns: Column[]): [SortKey, string][] {
  return [
    ['number', 'Number'],
    ['date', 'Date'],
    ['channel', 'Channel'],
    ['quote', 'Quote'],
    ['translation', 'Quote, translated'],
    ['verified', 'Verified first'],
    ['excluded', 'Excluded last'],
    ...columns.map((c, i): [SortKey, string] => [`c${i}`, c.name]),
  ];
}

export function FindingFilters({
  columns,
  facets,
  view: { filter, sort, onChange },
  columnView,
  onColumnView,
}: {
  columns: Column[];
  facets: Facets;
  view: FindingViewState;
  columnView: ColumnView;
  onColumnView: (view: ColumnView) => void;
}) {
  const [panel, setPanel] = useState<'filters' | 'columns' | null>(null);
  const [allChannels, setAllChannels] = useState(false);
  const set = (patch: Partial<FindingFilter>, typing = false) => onChange({ ...filter, ...patch }, sort, typing);
  const setSort = (next: Partial<FindingSort>) => onChange(filter, { ...sort, ...next });
  /** A click on the value that filters takes the filter away. */
  const toggled = (i: number, value: string) => {
    const values = { ...filter.values };
    if (values[i] === value) delete values[i];
    else values[i] = value;
    set({ values });
  };
  const count =
    [filter.channel, filter.from, filter.to, filter.verified, filter.excluded].filter((v) => v !== null).length +
    Object.keys(filter.values).length +
    Object.values(filter.texts).filter((t) => t.trim()).length;
  const shownChannels = allChannels ? facets.channels : facets.channels.slice(0, SHOWN_CHANNELS);

  const search = (
    <Input
      type="search"
      dir="auto"
      aria-label="Search quote and translation"
      placeholder="Search quote and translation"
      value={filter.q}
      onChange={(e) => set({ q: e.target.value }, true)}
    />
  );
  const sorting = (
    <div className="flex items-center gap-1">
      <Select aria-label="Sort by" value={sort.key} onChange={(e) => setSort({ key: e.target.value as SortKey })} className="min-w-0 flex-1">
        {sortOptions(columns).map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </Select>
      <Button
        aria-label={sort.desc ? 'Sorted from the end; sort from the start' : 'Sorted from the start; sort from the end'}
        onClick={() => setSort({ desc: !sort.desc })}
        icon={sort.desc ? <ArrowDown className="h-4 w-4" /> : <ArrowUp className="h-4 w-4" />}
      />
    </div>
  );

  return (
    <div className="space-y-2">
      <div className="hidden items-center gap-2 lg:flex">
        <div className="min-w-0 flex-1">{search}</div>
        <Button onClick={() => setPanel(panel === 'filters' ? null : 'filters')} aria-expanded={panel === 'filters'} icon={<SlidersHorizontal className="h-4 w-4" />}>
          Filters{count ? ` (${count})` : ''}
        </Button>
        {sorting}
        <Button onClick={() => setPanel(panel === 'columns' ? null : 'columns')} aria-expanded={panel === 'columns'} icon={<Columns3 className="h-4 w-4" />}>
          Columns
        </Button>
      </div>
      <Button
        className="w-full lg:hidden"
        onClick={() => setPanel(panel ? null : 'filters')}
        aria-expanded={panel !== null}
        icon={<SlidersHorizontal className="h-4 w-4" />}
      >
        Filter and sort{count || filter.q.trim() ? ` (${count + (filter.q.trim() ? 1 : 0)})` : ''}
      </Button>
      {panel ? (
        <div className="space-y-3 rounded-lg border border-rule bg-card p-4">
          <div className="space-y-2 lg:hidden">
            {search}
            {sorting}
          </div>
          {panel === 'filters' ? (
            <>
              {columns.map((c, i) => {
                const values = facets.columns[i];
                return (
                  <Group key={c.name} label={c.name}>
                    {values?.map((v) => <Chip key={v.value} label={v.value} count={v.count} on={filter.values[i] === v.value} onClick={() => toggled(i, v.value)} />)}
                    {c.type === 'text' ? (
                      <Input
                        type="search"
                        dir="auto"
                        aria-label={`Search in ${c.name}`}
                        placeholder="Contains…"
                        className="!w-48 !py-1 !text-[12.5px]"
                        value={filter.texts[i] ?? ''}
                        onChange={(e) => {
                          const texts = { ...filter.texts, [i]: e.target.value };
                          if (!e.target.value) delete texts[i];
                          set({ texts }, true);
                        }}
                      />
                    ) : null}
                  </Group>
                );
              })}
              <Group label="Channel">
                {shownChannels.map((c) => (
                  <Chip key={c.value} label={c.label} count={c.count} on={filter.channel === c.value} onClick={() => set({ channel: filter.channel === c.value ? null : c.value })} />
                ))}
                {facets.channels.length > SHOWN_CHANNELS ? (
                  <button type="button" className="cursor-pointer text-[12.5px] text-accent underline" onClick={() => setAllChannels(!allChannels)}>
                    {allChannels ? 'fewer' : `${formatNumber(facets.channels.length - SHOWN_CHANNELS)} more`}
                  </button>
                ) : null}
              </Group>
              <Group label="Day of the post (UTC)">
                <Input type="date" aria-label="From day" className="!w-40 !py-1" value={filter.from ?? ''} onChange={(e) => set({ from: e.target.value || null })} />
                <span className="text-[12.5px] text-muted">to</span>
                <Input type="date" aria-label="To day" className="!w-40 !py-1" value={filter.to ?? ''} onChange={(e) => set({ to: e.target.value || null })} />
              </Group>
              <div className="flex flex-wrap gap-x-8 gap-y-3">
                <Group label="Quote check">
                  <Chip label="verified" count={facets.verified.yes} on={filter.verified === true} onClick={() => set({ verified: filter.verified === true ? null : true })} />
                  <Chip label="unverified" count={facets.verified.no} on={filter.verified === false} onClick={() => set({ verified: filter.verified === false ? null : false })} />
                </Group>
                <Group label="By hand">
                  <Chip label="not excluded" count={facets.excluded.no} on={filter.excluded === false} onClick={() => set({ excluded: filter.excluded === false ? null : false })} />
                  <Chip label="excluded" count={facets.excluded.yes} on={filter.excluded === true} onClick={() => set({ excluded: filter.excluded === true ? null : true })} />
                </Group>
              </div>
            </>
          ) : null}
          {panel === 'columns' ? <ColumnList columns={columns} view={columnView} onChange={onColumnView} /> : null}
          <div className="flex flex-wrap gap-2 lg:hidden">
            <Button size="sm" onClick={() => setPanel(panel === 'columns' ? 'filters' : 'columns')}>
              {panel === 'columns' ? 'Filters' : 'Columns'}
            </Button>
          </div>
          {isFiltered(filter) ? (
            <button type="button" className="cursor-pointer text-[13px] text-accent underline" onClick={() => onChange(NO_FILTER, sort)}>
              Clear all filters
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ColumnList({ columns, view, onChange }: { columns: Column[]; view: ColumnView; onChange: (view: ColumnView) => void }) {
  const order = columnOrder(columns.length, view);
  return (
    <div className="space-y-2">
      <p className="text-[12.5px] text-muted">Only your view in this browser changes; the findings stay as they are.</p>
      <ul className="space-y-1">
        {order.map((i, at) => (
          <li key={i} className="flex items-center gap-2 text-[13.5px]">
            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
              <input type="checkbox" checked={!view.hidden.includes(i)} onChange={(e) => onChange(hideColumn(view, i, !e.target.checked))} />
              <bdi className="min-w-0 break-words [overflow-wrap:anywhere]">{columns[i]!.name}</bdi>
            </label>
            <Button size="sm" variant="ghost" aria-label={`Move ${columns[i]!.name} up`} disabled={at === 0} onClick={() => onChange(moveColumn(columns.length, view, i, -1))} icon={<ArrowUp className="h-3.5 w-3.5" />} />
            <Button size="sm" variant="ghost" aria-label={`Move ${columns[i]!.name} down`} disabled={at === order.length - 1} onClick={() => onChange(moveColumn(columns.length, view, i, 1))} icon={<ArrowDown className="h-3.5 w-3.5" />} />
          </li>
        ))}
      </ul>
      {view.order.length || view.hidden.length ? (
        <Button size="sm" onClick={() => onChange(ORIGINAL)}>
          Original columns
        </Button>
      ) : null}
    </div>
  );
}
