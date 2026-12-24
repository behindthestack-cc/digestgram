// The filter and sorting of a set's posts: ready filters of one click, a sentence of one's own, and
// the order. A value of a user's own question (#122) is a further choice of the sentence and of the order.

import React, { useEffect, useState } from 'react';
import { Button, cx } from '../ui';
import { Fold } from './Fold';
import { isFinding, MEASURES, MIN_HOSTILE, MIN_SIDES, NO_FIND, type Find, type Measure, type Ready } from '../../shared/commentFind';
import { MIN_FOR_SHARE } from '../../shared/commentNumbers';
import type { SetQuestion } from '../../shared/commentQuestions';

const READY_WORDS: Record<Ready, string> = {
  against: 'More against than for',
  for: 'More for than against',
  hostile: 'Many hostile comments',
  'for-hostile': 'More for than against, but with hostile comments',
};

const enough = `This needs ${MIN_FOR_SHARE} judged comments and at least ${MIN_SIDES} for or against; mixed ones are neither.`;
const meaningOf = (ready: Ready, hostile: number): string =>
  ({
    against: `Posts where more comments oppose them than support them. ${enough}`,
    for: `Posts where more comments support them than oppose them. ${enough}`,
    hostile: `Posts with at least ${hostile}% of their judged comments hostile. This needs ${MIN_FOR_SHARE} judged comments.`,
    'for-hostile': `Posts where more comments support than oppose them and at least ${MIN_HOSTILE} are hostile. ${enough}`,
  })[ready];

type BuiltIn = (typeof MEASURES)[number];
const SHARE_WORDS: Record<BuiltIn, string> = {
  support: 'support',
  oppose: 'oppose',
  mixed: 'both support and oppose',
  unsure: 'are unsure',
  hostile: 'are hostile',
};
const SORT_WORDS: Record<BuiltIn | 'comments', string> = {
  comments: 'number of comments',
  support: 'share that support',
  oppose: 'share that oppose',
  mixed: 'share that do both',
  unsure: 'share that are unsure',
  hostile: 'share that are hostile',
};

const field = 'max-w-full min-w-0 rounded-md border border-rule bg-card px-2 py-1 text-[13px] text-ink';

/** Every value of the set's questions, as a choice of the sentence and of the order. */
const ownMeasures = (questions: SetQuestion[]) =>
  questions.flatMap((q) => q.values.map((v) => ({ of: `q:${q.id}:${v.key}` as Measure, words: `${v.words}: ${q.words}` })));

/** A field for a whole number from 1 on. What is typed stays in it, also while it is no such number yet; else it follows `value`. */
function NumberField({
  value,
  max = 999_999_999,
  onNumber,
  ...input
}: {
  value: number | null;
  max?: number;
  onNumber: (n: number | null) => void;
  className: string;
  'aria-label'?: string;
}) {
  const [typed, setTyped] = useState(String(value ?? ''));
  const numberIn = (text: string) => (/^\d{1,9}$/.test(text) && Number(text) >= 1 && Number(text) <= max ? Number(text) : null);
  // Another value than the typed one comes from the address, such as by the browser's "back".
  useEffect(() => {
    if (numberIn(typed) !== value) setTyped(String(value ?? ''));
  }, [value]);
  return (
    <input
      type="number"
      min={1}
      max={max}
      value={typed}
      onChange={(e) => {
        setTyped(e.target.value);
        onNumber(numberIn(e.target.value));
      }}
      {...input}
    />
  );
}

export function FindBar({
  find,
  judged,
  questions,
  onFind,
}: {
  find: Find;
  judged: boolean;
  questions: SetQuestion[];
  onFind: (find: Find, typing?: boolean) => void;
}) {
  const ownChoices = ownMeasures(questions);
  /** The choice of the sentence while it has no number and so isn't in the address. */
  const [chosen, setChosen] = useState<Measure>('oppose');
  const of = find.share?.of ?? chosen;
  const filtered = find.share !== null || find.least !== null;
  const [open, setOpen] = useState(filtered);
  useEffect(() => {
    if (filtered) setOpen(true);
  }, [filtered]);
  return (
    <div className="space-y-2 text-[13px] text-ink">
      {judged ? (
        <>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(READY_WORDS) as Ready[]).map((ready) => (
              <button
                key={ready}
                type="button"
                aria-pressed={find.ready === ready}
                onClick={() => onFind({ ...find, ready: find.ready === ready ? null : ready })}
                className={cx(
                  'cursor-pointer rounded-full border px-3 py-1 text-left text-[13px]',
                  find.ready === ready ? 'border-accent bg-accent-soft font-medium text-accent' : 'border-rule bg-card hover:bg-[#f3f0e9]',
                )}
              >
                {READY_WORDS[ready]}
              </button>
            ))}
          </div>
          {find.ready ? <p className="text-[12.5px] text-muted">{meaningOf(find.ready, find.hostile)}</p> : null}
          {find.ready === 'hostile' ? (
            <label className="block">
              Limit{' '}
              <NumberField className={cx(field, 'w-20')} value={find.hostile} max={100} onNumber={(n) => n && onFind({ ...find, hostile: n }, true)} />%
            </label>
          ) : null}
        </>
      ) : null}
      <Fold title="A filter of your own" open={open} onToggle={setOpen}>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-2">
          {judged ? (
            <span className="flex max-w-full min-w-0 flex-wrap items-center gap-1.5">
              At least{' '}
              <NumberField
                aria-label="Share in per cent"
                className={cx(field, 'w-20')}
                value={find.share?.from ?? null}
                max={100}
                onNumber={(from) => {
                  setChosen(of);
                  onFind({ ...find, share: from ? { of, from } : null }, true);
                }}
              />
              %{' '}
              <select
                aria-label="Share of what"
                className={field}
                value={of}
                onChange={(e) => {
                  setChosen(e.target.value as Measure);
                  if (find.share) onFind({ ...find, share: { of: e.target.value as Measure, from: find.share.from } });
                }}
              >
                {MEASURES.map((m) => (
                  <option key={m} value={m}>
                    {SHARE_WORDS[m]}
                  </option>
                ))}
                {ownChoices.map((m) => (
                  <option key={m.of} value={m.of}>
                    {m.words}
                  </option>
                ))}
              </select>
            </span>
          ) : null}
          <label className="flex max-w-full min-w-0 flex-wrap items-center gap-1.5">
            At least{' '}
            <NumberField className={cx(field, 'w-24')} value={find.least} onNumber={(least) => onFind({ ...find, least }, true)} />{' '}
            comments under the post
          </label>
        </div>
      </Fold>
      <div className="flex flex-wrap items-center gap-1.5">
        <label className="flex max-w-full min-w-0 flex-wrap items-center gap-1.5">
          Sort by{' '}
          <select className={field} value={find.sort} onChange={(e) => onFind({ ...find, sort: e.target.value as Find['sort'] })}>
            {(['comments', ...(judged ? MEASURES : [])] as (BuiltIn | 'comments')[]).map((key) => (
              <option key={key} value={key}>
                {SORT_WORDS[key]}
              </option>
            ))}
            {judged
              ? ownChoices.map((m) => (
                  <option key={m.of} value={m.of}>
                    share of {m.words}
                  </option>
                ))
              : null}
          </select>
        </label>
        <select aria-label="Direction" className={field} value={find.asc ? 'asc' : 'desc'} onChange={(e) => onFind({ ...find, asc: e.target.value === 'asc' })}>
          <option value="desc">highest first</option>
          <option value="asc">lowest first</option>
        </select>
        {isFinding(find) ? (
          <Button size="sm" onClick={() => onFind(NO_FIND)}>
            Clear
          </Button>
        ) : null}
      </div>
    </div>
  );
}
