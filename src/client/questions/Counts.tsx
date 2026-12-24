// What code counted from the verified findings: the same numbers the reconciler was given.

import React from 'react';
import { Card, CardHeader, formatDay, formatNumber } from '../ui';
import { countWords } from '../../shared/words';
import type { UnifiedName } from '../../shared/answers';
import { countableFindings, countFindings, countNames, type Count } from '../../shared/findingCounts';
import type { Column, FindingView } from '../../shared/questions';

/** Posts and channels are named only where they aren't the number of findings. */
function words({ findings, posts, channels }: Partial<Count> & { findings: number }): string {
  return [
    countWords(findings, 'finding'),
    posts !== undefined && posts !== findings ? countWords(posts, 'post') : null,
    channels !== undefined && channels !== findings ? countWords(channels, 'channel') : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

function Rows({ title, rows }: { title: string; rows: { key: string; label: string; count: string }[] }) {
  return (
    <div>
      <h3 className="text-[11px] font-semibold tracking-wide text-muted uppercase">
        <bdi>{title}</bdi>
      </h3>
      <dl className="mt-1 space-y-0.5 text-[13px]">
        {rows.map((r) => (
          <div key={r.key} className="flex flex-wrap justify-between gap-x-3">
            <dt className="min-w-0 break-words text-ink [overflow-wrap:anywhere]">
              <bdi>{r.label}</bdi>
            </dt>
            <dd>{r.count}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** How many names are shown before the rest is folded away. */
const SHOWN_NAMES = 10;

const nameRows = (values: ({ value: string } & Count)[]) => values.map((v) => ({ key: v.value, label: v.value, count: words(v) }));

export function Counts({ columns, findings, names = [] }: { columns: Column[]; findings: FindingView[]; names?: UnifiedName[] }) {
  const countable = countableFindings(findings);
  if (countable.length === 0) return null;
  const counts = countFindings(countable, columns);
  const perName = countNames(countable, columns, names);
  return (
    <Card>
      <CardHeader title="Counts" subtitle="Counted from the verified findings, not by a model." />
      <div className="space-y-4 p-5">
        {counts.columns.length > 0 ? (
          <div className="grid gap-5 sm:grid-cols-2">
            {counts.columns.map((c) => (
              <Rows key={c.name} title={c.name} rows={c.values.map((v) => ({ key: v.value, label: v.value, count: words(v) }))} />
            ))}
          </div>
        ) : null}
        {perName.map((c) => (
          <div key={c.name}>
            <Rows title={`${c.name}, spellings put together by the model`} rows={nameRows(c.values.slice(0, SHOWN_NAMES))} />
            {c.values.length > SHOWN_NAMES ? (
              <details className="mt-1">
                <summary className="cursor-pointer text-[13px] text-accent">{formatNumber(c.values.length - SHOWN_NAMES)} more names</summary>
                <Rows title={c.name} rows={nameRows(c.values.slice(SHOWN_NAMES))} />
              </details>
            ) : null}
          </div>
        ))}
        <details>
          <summary className="cursor-pointer text-[13px] text-accent">By channel and by day</summary>
          <div className="mt-3 grid gap-5 sm:grid-cols-2">
            <Rows title="Channel" rows={counts.channels.map((c) => ({ key: c.channelId, label: c.channel, count: words(c) }))} />
            <Rows
              title="Day (UTC)"
              rows={counts.days.map((d) => ({ key: d.day, label: formatDay(Date.parse(`${d.day}T12:00:00Z`) / 1000), count: words(d) }))}
            />
          </div>
        </details>
      </div>
    </Card>
  );
}
