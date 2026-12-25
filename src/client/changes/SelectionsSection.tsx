// What two selections of the two collections kept, and their comment sets (#163).

import React, { useEffect, useState } from 'react';
import { loadFailure } from '../api';
import { Callout, Card, CardHeader, Spinner, formatDateTime, formatNumber } from '../ui';
import { Differences } from '../compare/Differences';
import { changesApi } from './api';
import { GroupRow } from './GroupRow';
import { CommentsCompared } from './CommentsCompared';
import {
  KEPT_GROUPS,
  OTHERWISE_WORDS,
  askedWordsOf,
  type Asked,
  groupTitle,
  recordedPairs,
  type ComparedPick,
  type SelectionChanges,
  type SelectionChoices,
} from '../../shared/changes';

function Picker({ label, picks, value, onChange }: { label: string; picks: ComparedPick[]; value: string; onChange: (id: string) => void }) {
  return (
    <label className="block min-w-0 text-[12.5px] text-muted">
      {label}
      <select className="mt-1 block w-full min-w-0 rounded-md border border-rule bg-card px-2 py-1.5 text-[13px] text-ink" value={value} onChange={(e) => onChange(e.target.value)}>
        {picks.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name} ({formatDateTime(s.createdAt)})
          </option>
        ))}
      </select>
    </label>
  );
}

/** Why nothing is said to be new among the kept posts. */
export function NotGrouped({ asked, below }: { asked: Exclude<Asked, 'same'>; below: boolean }) {
  const { title, text } = askedWordsOf(asked, below);
  return (
    <Callout tone="warn" title={title}>
      {text}
    </Callout>
  );
}

export function SelectionsSection({ earlier, later, choices, open, onOpen }: {
  earlier: string;
  later: string;
  choices: SelectionChoices;
  open: { group: string; pair: [string, string] | null } | null;
  onOpen: (group: string, pair: [string, string], count: number) => void;
}) {
  const [pair, setPair] = useState<[string, string] | null>(() => recordedPairs(choices)[0] ?? (choices.earlier[0] && choices.later[0] ? [choices.earlier[0].id, choices.later[0].id] : null));
  const [got, setGot] = useState<SelectionChanges | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!pair) return;
    let over = false;
    setGot(null);
    setError(null);
    changesApi.selections(earlier, later, pair[0], pair[1]).then(
      (r) => !over && setGot(r.selections),
      (err) => !over && setError(loadFailure(err)),
    );
    return () => {
      over = true;
    };
  }, [earlier, later, pair?.[0], pair?.[1]]);

  if (!pair) {
    return (
      <Card>
        <CardHeader title="Selections" />
        <p className="px-5 py-4 text-[13px] text-muted">Both collections need a selection to say what is newly kept.</p>
      </Card>
    );
  }
  return (
    <>
      <Card>
        <CardHeader title="Selections" subtitle="What one selection of each collection kept." />
        <div className="space-y-3 px-5 py-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Picker label="Earlier" picks={choices.earlier} value={pair[0]} onChange={(id) => setPair([id, pair[1]])} />
            <Picker label="Later" picks={choices.later} value={pair[1]} onChange={(id) => setPair([pair[0], id])} />
          </div>
          {error ? <Callout tone="bad">{error}</Callout> : null}
          {!got && !error ? <Spinner /> : null}
          {got ? (
            <>
              <p className="text-[13px] text-muted">
                Kept: {formatNumber(got.keptFirst)} before, {formatNumber(got.keptSecond)} now.
              </p>
              {got.groups && got.differs.length ? (
                <Callout tone="warn">Both asked the same, but with other thresholds or filters, which are below. That alone can change what is kept.</Callout>
              ) : null}
              {got.groups ? (
                <div className="divide-y divide-rule">
                  {KEPT_GROUPS.map((g) => (
                    <GroupRow
                      key={g}
                      title={groupTitle(g)}
                      count={got.groups![g]}
                      note={g === 'now-otherwise' || g === 'lost-otherwise' ? OTHERWISE_WORDS : undefined}
                      open={open?.group === g && open.pair?.join() === pair.join()}
                      onOpen={() => onOpen(g, pair, got.groups![g])}
                    />
                  ))}
                </div>
              ) : (
                <NotGrouped asked={got.asked as Exclude<Asked, 'same'>} below={got.differs.length > 0} />
              )}
            </>
          ) : null}
        </div>
      </Card>
      {got?.differs.length ? <Differences fields={got.differs} related={false} /> : null}
      {got ? <CommentsCompared sides={got.comments} /> : null}
    </>
  );
}
