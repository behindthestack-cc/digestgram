// Which comments of a post are read: the way, and how many.

import React from 'react';
import { Field, Input } from '../ui';
import type { CommentWay } from '../../shared/comments';

const WAYS: { value: CommentWay; label: string; about: string }[] = [
  {
    value: 'spread',
    label: 'Spread from the first to the last',
    about: 'Blocks at even distances through the thread. Evenly by number and not by time, so a busy first hour weighs more.',
  },
  { value: 'newest', label: 'The newest', about: 'The last ones written. The current mood, not the first reactions.' },
  { value: 'most', label: 'The most reactions or replies', about: 'What caught on, among the oldest 1,000 comments. Later ones are not looked at.' },
];

export interface Numbers {
  perPost: string;
  share: string;
  total: string;
}

export function ChooseWay({
  way,
  onWay,
  numbers,
  onNumbers,
}: {
  way: CommentWay;
  onWay: (way: CommentWay) => void;
  numbers: Numbers;
  onNumbers: (numbers: Numbers) => void;
}) {
  const number = (name: keyof Numbers, max?: number) => (
    <Input type="number" min={1} max={max} value={numbers[name]} onChange={(e) => onNumbers({ ...numbers, [name]: e.target.value })} />
  );
  return (
    <>
      <fieldset className="min-w-0 space-y-3 border-t border-rule px-5 py-4">
        <legend className="sr-only">Which comments of a post</legend>
        <p className="text-[13px] font-medium text-ink">Which comments of a post</p>
        {WAYS.map((w) => (
          <label key={w.value} className="flex cursor-pointer items-start gap-2 text-[13.5px] text-ink">
            <input type="radio" name="choose" className="mt-1" checked={way === w.value} value={w.value} onChange={() => onWay(w.value)} />
            <span>
              {w.label}
              <span className="block text-[12.5px] leading-relaxed text-muted">{w.about}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="grid gap-4 border-t border-rule px-5 py-4 sm:grid-cols-2">
        <Field label="At most this many comments per post">{number('perPost')}</Field>
        <Field label="And at most this share of a post’s comments, in %" hint="Leave empty for none. With both set, the smaller counts.">
          {number('share', 100)}
        </Field>
        <Field label="At most this many in one fetch" hint="Posts with the most comments are read first. The rest are listed as left out.">
          {number('total')}
        </Field>
      </div>
    </>
  );
}
