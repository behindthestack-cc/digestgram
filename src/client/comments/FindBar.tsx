// The filter and sorting of a set's posts: ready filters of one click, a sentence of one's own, and
// the order. A value of a user's own question (#122) is a further choice of the sentence and of the order.

import React, { useState } from 'react';
import { Button, cx } from '../ui';
import { HOSTILE_DEFAULT, isFinding, MEASURES, MIN_HOSTILE, MIN_SIDES, NO_FIND, type Find, type Measure, type Ready } from '../../shared/commentFind';
import { MIN_FOR_SHARE } from '../../shared/commentNumbers';
import type { SetQuestion } from '../../shared/commentQuestions';

const READY_WORDS: Record<Ready, string> = {
  against: 'More against than for',
  for: 'More for than against',
  hostile: 'Many hostile comments',
  'for-hostile': 'More for than against, but with hostile comments',
};

const sided = `from ${MIN_FOR_SHARE} judged comments and at least ${MIN_SIDES} that take a side`;
const meaningOf = (ready: Ready, hostile: number): string =>
  ({
    against: `Posts where more comments oppose them than support them, ${sided}.`,
    for: `Posts where more comments support them than oppose them, ${sided}.`,
    hostile: `Posts with at least ${hostile} % of their comments hostile, from ${MIN_FOR_SHARE} comments on.`,
    'for-hostile': `Posts where more comments support than oppose them and at least ${MIN_HOSTILE} are hostile, ${sided}.`,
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
const percentIn = (value: string) => (/^\d{1,3}$/.test(value) && Number(value) >= 1 && Number(value) <= 100 ? Number(value) : null);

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
  const [of, setOf] = useState<Measure>(find.share?.of ?? 'oppose');
  const [own, setOwn] = useState(find.share !== null || find.least !== null);
  const sort = find.sort ?? 'comments';
  // The order of the set is by number of comments, so it needs no word in the address.
  const sortBy = (key: Measure | 'comments', asc: boolean) => onFind({ ...find, sort: key === 'comments' && !asc ? null : key, asc });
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
              <input
                type="number"
                min={1}
                max={100}
                className={cx(field, 'w-20')}
                defaultValue={find.hostile}
                onChange={(e) => onFind({ ...find, hostile: percentIn(e.target.value) ?? HOSTILE_DEFAULT }, true)}
              />{' '}
              %
            </label>
          ) : null}
        </>
      ) : null}
      <details open={own} onToggle={(e) => setOwn(e.currentTarget.open)}>
        <summary className="cursor-pointer font-medium text-accent">A filter of your own</summary>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-2">
          {judged ? (
            <span className="flex max-w-full min-w-0 flex-wrap items-center gap-1.5">
              At least{' '}
              <input
                type="number"
                min={1}
                max={100}
                aria-label="Share in per cent"
                className={cx(field, 'w-20')}
                value={find.share?.from ?? ''}
                onChange={(e) => {
                  const from = percentIn(e.target.value);
                  onFind({ ...find, share: from ? { of, from } : null }, true);
                }}
              />{' '}
              %{' '}
              <select
                aria-label="Share of what"
                className={field}
                value={of}
                onChange={(e) => {
                  setOf(e.target.value as Measure);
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
            <input
              type="number"
              min={1}
              className={cx(field, 'w-24')}
              value={find.least ?? ''}
              onChange={(e) => onFind({ ...find, least: /^[1-9]\d{0,8}$/.test(e.target.value) ? Number(e.target.value) : null }, true)}
            />{' '}
            comments under the post
          </label>
        </div>
      </details>
      <div className="flex flex-wrap items-center gap-1.5">
        <label className="flex max-w-full min-w-0 flex-wrap items-center gap-1.5">
          Sort by{' '}
          <select className={field} value={sort} onChange={(e) => sortBy(e.target.value as Measure | 'comments', find.asc)}>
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
        <select aria-label="Direction" className={field} value={find.asc ? 'asc' : 'desc'} onChange={(e) => sortBy(sort, e.target.value === 'asc')}>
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
