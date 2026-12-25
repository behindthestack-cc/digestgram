// A day in a finding's value that doesn't fit what its post says (#150). The server works it out
// whenever findings are read (src/server/days/check.ts); nothing of it is stored.

import type { WrittenAnswer } from './answers.js';
import type { FindingView } from './questions.js';

export interface DayMark {
  /** The number of the column. */
  column: number;
  /** Which rule found it: an Iranian day converted wrongly, a day or a year the post doesn't give, a weekday. */
  rule: 'converted' | 'year' | 'weekday';
  /** The post's own words that code compared the day with. */
  words: string;
  /** The days, as YYYY-MM-DD, that the words mean; none for a weekday. */
  expected: string[];
  /** For the table. */
  short: string;
  /** For the opened finding and the export. */
  long: string;
}

/** What a day is compared with, in words: where some findings are of comments (#125), not only posts. */
const sources = (findings: { comment?: unknown }[]): string => (findings.some((f) => f.comment) ? 'post or comment' : 'post');

export const markName = (findings: { comment?: unknown }[]): string => `day doesn’t fit the ${sources(findings)}`;

const BRACKETS = /\((?:[^()]|\([^()]*\))*\)|（[^（）]*）/g;
const A_DAY = /(?<![\d-])\d{4}-\d{2}-\d{2}(?![\d-])/g;

export const bracketsOf = (value: string): string[] => value.match(BRACKETS) ?? [];

/**
 * The full days that a value gives as its own. One inside brackets isn't one: there the supplied
 * timeline writes the day of the post ("post of 2026-12-28"), or the post's words.
 */
export const fullDays = (value: string): string[] => value.replace(BRACKETS, ' ').match(A_DAY) ?? [];

export const hasFullDay = (value: string): boolean => fullDays(value).length > 0;

/** Whether any of these findings has a full day in any column: only then is anything said about marks. */
export const holdsDays = (findings: { values: { value: string }[] }[]): boolean =>
  findings.some((f) => f.values.some(({ value }) => hasFullDay(value)));

export const isDayMarked = (f: { dayMarks?: DayMark[] }): boolean => (f.dayMarks?.length ?? 0) > 0;

/** Beside the count of the unverified findings. `kept`: the answer was written without the marked days. */
export function dayMarkSentence(all: { comment?: unknown; dayMarks?: DayMark[] }[], kept: boolean): string {
  const findings = all.filter(isDayMarked).length;
  const one = findings === 1;
  const where = one ? '1 finding' : `${findings.toLocaleString('en-US')} findings`;
  const without = kept ? ` The answer isn’t given ${one ? 'that day' : 'those days'}.` : '';
  return `In ${where} a day doesn’t fit its ${sources(all)}. ${one ? 'It is' : 'They are'} marked in the table.${without}`;
}

/**
 * Whether a stored answer may name a day that is marked now: it was written before days were checked,
 * from a finding that has one. One that was held back then can't have given it.
 */
export const writtenBeforeDays = (
  answer: Pick<WrittenAnswer, 'daysChecked' | 'heldBack' | 'model'> | null,
  findings: Pick<FindingView, 'number' | 'verified' | 'dayMarks'>[],
): boolean =>
  answer !== null && answer.model !== null && !answer.daysChecked && findings.some((f) => f.verified && isDayMarked(f) && !answer.heldBack?.includes(f.number));

export const ANSWER_BEFORE_DAYS =
  'This answer was written before days were checked against their posts, so it may name a day that is marked here.';
