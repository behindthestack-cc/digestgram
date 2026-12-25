// What changed between two collections of a line (#163): one headline, the groups of posts, the
// channels, two selections and their comments. What couldn't be compared stands below, never hidden.

import React, { useEffect, useRef, useState } from 'react';
import { loadFailure } from '../api';
import { Callout, Card, CardHeader, Spinner, formatDateTime } from '../ui';
import { navigate } from '../App';
import { changesApi, type LineCollection } from './api';
import { GroupList } from './GroupList';
import { GroupRow } from './GroupRow';
import { ChannelsCard } from './ChannelsCard';
import { SelectionsSection } from './SelectionsSection';
import { GONE_WORDS, NOT_COMPARABLE, REASON_TITLE, REASON_WORDS, groupTitle, notComparableCount, type Changes, type SelectionChoices, type SideName } from '../../shared/changes';
import { countWords } from '../../shared/words';

type Open = { group: string; pair: [string, string] | null; count: number };

export function ChangesPage({ a, b }: { a: string; b?: string }) {
  const [line, setLine] = useState<{ projectId: string; self: LineCollection; collections: LineCollection[] } | null>(null);
  const [data, setData] = useState<{ changes: Changes; selections: SelectionChoices } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let over = false;
    setData(null);
    setError(null);
    changesApi.line(a).then(
      (l) => {
        if (over) return;
        setLine(l);
        const other = b ?? l.collections.at(-1)?.id;
        if (other === undefined) return;
        changesApi.view(a, other).then(
          (r) => !over && setData(r),
          (err) => !over && setError(loadFailure(err)),
        );
      },
      (err) => !over && setError(loadFailure(err)),
    );
    return () => {
      over = true;
    };
  }, [a, b]);
  if (error) return <Callout tone="bad">{error}</Callout>;
  if (line && !b && line.collections.length === 0) {
    return <Callout tone="accent">There is nothing to compare it with yet: refresh the collection, or merge and combine what you have.</Callout>;
  }
  if (!line || !data) return <Spinner />;
  return <ChangesView key={`${data.changes.earlier.id}/${data.changes.later.id}`} data={data} line={[line.self, ...line.collections]} />;
}

export function ChangesView({ data, line }: { data: { changes: Changes; selections: SelectionChoices }; line: LineCollection[] }) {
  const { changes: c, selections } = data;
  const [open, setOpen] = useState<Open | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const show = (group: string, count: number, pair: [string, string] | null = null) => {
    setOpen({ group, pair, count });
    setTimeout(() => list.current?.scrollIntoView({ behavior: 'smooth' }), 0);
  };
  const { posts } = c;
  const row = (group: string, count: number, note?: string, title = groupTitle(group)) => (
    <GroupRow key={group} title={title} count={count} note={note} open={open?.group === group && !open.pair} onOpen={() => show(group, count)} />
  );
  const byLine = [...line].sort((x, y) => x.readAt.localeCompare(y.readAt));
  const sides: { side: SideName; title: string; of: Changes['earlier'] }[] = [
    { side: 'earlier', title: 'Earlier', of: c.earlier },
    { side: 'later', title: 'Later', of: c.later },
  ];

  return (
    <div className="space-y-5">
      <header>
        <p className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">
          <a className="hover:text-accent" href={`#/project/${c.projectId}`}>
            {c.projectName || 'project'}
          </a>{' '}
          · what changed
        </p>
        <h1 className="mt-0.5 text-[22px] font-semibold tracking-tight break-words text-ink">{c.headline}</h1>
      </header>

      <Card>
        <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
          {sides.map(({ side, title, of }) => (
            <label key={side} className="block min-w-0 text-[12.5px] text-muted">
              {title}: {countWords(of.posts, 'post')}, read {formatDateTime(of.readAt)}
              <select
                className="mt-1 block w-full min-w-0 rounded-md border border-rule bg-card px-2 py-1.5 text-[13px] text-ink"
                value={of.id}
                onChange={(e) => navigate(`changes/${e.target.value}/${side === 'earlier' ? c.later.id : c.earlier.id}`)}
              >
                {byLine.map((l) => (
                  <option key={l.id} value={l.id} disabled={l.id === (side === 'earlier' ? c.later.id : c.earlier.id)}>
                    {l.name} ({formatDateTime(l.readAt)})
                  </option>
                ))}
              </select>
              <a className="mt-1 inline-block text-accent underline" href={`#/collection/${of.id}`}>
                Open this collection
              </a>
            </label>
          ))}
        </div>
      </Card>

      {[c.earlier, c.later].some((s) => s.incomplete) ? (
        <Callout tone="warn" title={`${c.earlier.incomplete && c.later.incomplete ? 'Both collections are' : `The ${c.earlier.incomplete ? 'earlier' : 'later'} collection is`} incomplete`}>
          Posts of channels that weren’t read aren’t counted as missing or new.
        </Callout>
      ) : null}

      <Card>
        <CardHeader title="Posts" subtitle="Edited means that the text differs: views, comments and reactions grow with time and say nothing." />
        <div className="divide-y divide-rule px-5 py-1">
          {row('new', posts.new)}
          {row('edited', posts.edited)}
          {row('gone', posts.gone, GONE_WORDS)}
          {row('same', posts.same)}
        </div>
      </Card>

      {notComparableCount(posts) > 0 ? (
        <Card>
          <CardHeader
            title={`Not comparable (${notComparableCount(posts).toLocaleString('en-US')})`}
            subtitle="The other reading couldn’t have seen these posts, or nobody knows. They are not news."
          />
          <div className="divide-y divide-rule px-5 py-1">
            {NOT_COMPARABLE.map((reason) => ({ reason, sides: posts.notComparable.filter((n) => n.reason === reason) }))
              .filter(({ sides: found }) => found.length > 0)
              .map(({ reason, sides: found }) => (
                <div key={reason} className="py-2.5">
                  <p className="text-[13.5px] font-medium text-ink">{REASON_TITLE[reason]}</p>
                  <p className="text-[12.5px] text-muted">{REASON_WORDS[reason]}</p>
                  {found.map((n) => row(`nc-${n.side}-${reason}`, n.count, undefined, `only in the ${n.side} collection`))}
                </div>
              ))}
          </div>
        </Card>
      ) : null}

      <ChannelsCard changes={c} />

      <SelectionsSection earlier={c.earlier.id} later={c.later.id} choices={selections} open={open} onOpen={(group, pair, count) => show(group, count, pair)} />

      <div ref={list} className="scroll-mt-16">
        {open ? <GroupList earlier={c.earlier.id} later={c.later.id} group={open.group} pair={open.pair} count={open.count} /> : null}
      </div>
    </div>
  );
}
