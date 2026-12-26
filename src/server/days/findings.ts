// The check of days as it is applied to stored findings (#150), each time they are read.

import { whenTextsGo } from '../db.js';
import { fullDays, hasFullDay, type DayMark } from '../../shared/dayMark.js';
import type { FieldValue, UnverifiedReason } from '../../shared/questions.js';
import { checkDay, inPostsWords, withoutDay, type Beside, type Checked, type Fault } from './check.js';
import { forgetTexts } from './words.js';

/** What a finding's days are compared with (see `Checked`); null where its text isn't known. */
export type DaysSource = Pick<Checked, 'text' | 'date' | 'under'> | null;

/** `comment` is null for one that is deleted, and undefined for a finding of the post. */
export function daysSource(reason: UnverifiedReason | null, post: Beside | null | undefined, comment?: Beside | null, answered?: Beside | null): DaysSource {
  // What is said of a comment that the reader wasn't given is from no text.
  if (!post || comment === null || reason === 'no_such_comment') return null;
  return comment ? { ...comment, under: answered ? [post, answered] : [post] } : post;
}

interface Of {
  source: DaysSource;
  quote: string;
  /** A quote that isn't in the post says nothing about what the post says. */
  verified: boolean;
}

/**
 * What was found out already, by everything it was found out from: the same table is opened again and
 * again, and reading posts takes most of the time. Nothing is stored beyond this process.
 */
const known = new Map<string, Fault | null>();

/** Drops everything that is kept here of posts, whatever collection they are from: it is worked out again. */
export function forgetDays(): void {
  known.clear();
  forgetTexts();
}

whenTextsGo(forgetDays);

function checkOnce(of: Checked): Fault | null {
  const key = JSON.stringify([of.value, of.date, of.quote, of.text, of.under]);
  let fault = known.get(key);
  if (fault === undefined) {
    fault = checkDay(of);
    if (known.size >= 10_000) known.clear();
    known.set(key, fault);
  }
  return fault;
}

export function dayMarks(values: FieldValue[], { source, quote, verified }: Of): DayMark[] {
  if (source === null) return [];
  return values.flatMap(({ value }, column) => {
    const fault = hasFullDay(value) ? checkOnce({ ...source, value, quote: verified ? quote : '' }) : null;
    return fault ? [{ column, ...fault }] : [];
  });
}

/** A value as a request of the reconciler holds it; `postsWords` keeps it from being taken for a name. */
export type SentValue = FieldValue & { postsWords?: true };

/** What a finding gives a request of the reconciler, without any day that was marked. */
export function checkedForRequest(values: FieldValue[], translation: string, of: Of): { values: SentValue[]; translation: string } {
  const marks = dayMarks(values, of);
  // The translation and the other columns can name the wrong day too.
  const clean = (text: string) => marks.reduce((left, { column, words }) => withoutDay(left, fullDays(values[column]!.value)[0]!, words), text);
  return {
    values: values.map((v, column): SentValue => {
      const mark = marks.find((m) => m.column === column);
      if (mark) return { value: clean(inPostsWords(v.value, mark.words)), postsWords: true };
      const value = clean(v.value);
      return value === v.value ? v : { ...v, value };
    }),
    translation: clean(translation),
  };
}
