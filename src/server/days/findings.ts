// The check of days as it is applied to stored findings (#150), each time they are read.

import { fullDays, hasFullDay, type DayMark } from '../../shared/dayMark.js';
import type { FieldValue } from '../../shared/questions.js';
import { checkDay, inPostsWords, type Checked, type Fault } from './check.js';

interface Of {
  quote: string;
  /** A quote that isn't in the post says nothing about what the post says. */
  verified: boolean;
  /** The post's text and date; both null where the reader named no post. */
  text: string | null;
  date: number | null;
}

/**
 * What was found out already, by everything it was found out from: the same table is opened again and
 * again, and reading posts takes most of the time. Nothing is stored beyond this process.
 */
const known = new Map<string, Fault | null>();

function checkOnce(of: Checked): Fault | null {
  const key = JSON.stringify([of.value, of.date, of.quote, of.text]);
  let fault = known.get(key);
  if (fault === undefined) {
    fault = checkDay(of);
    if (known.size >= 10_000) known.clear();
    known.set(key, fault);
  }
  return fault;
}

export function dayMarks(values: FieldValue[], { quote, verified, text, date }: Of): DayMark[] {
  if (text === null || date === null) return [];
  return values.flatMap(({ value }, column) => {
    const fault = hasFullDay(value) ? checkOnce({ value, quote: verified ? quote : '', text, date }) : null;
    return fault ? [{ column, ...fault }] : [];
  });
}

/** A value as a request of the reconciler holds it; `postsWords` keeps it from being taken for a name. */
export type SentValue = FieldValue & { postsWords?: true };

/** What a finding gives a request of the reconciler, without any day that was marked. */
export function checkedForRequest(values: FieldValue[], translation: string, of: Of): { values: SentValue[]; translation: string } {
  const marks = dayMarks(values, of);
  let said = translation;
  const checked = values.map((v, column): SentValue => {
    const mark = marks.find((m) => m.column === column);
    if (!mark) return v;
    // A translation can name the wrong day too.
    said = said.replaceAll(fullDays(v.value)[0]!, mark.words);
    return { value: inPostsWords(v.value, mark.words), postsWords: true };
  });
  return { values: checked, translation: said };
}
