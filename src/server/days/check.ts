// Whether a day that a model wrote into a finding fits what the post says (#150). Pure: a value, the
// finding's quote and a text with its date go in, and nothing or what code worked out comes out.
// Nothing is changed. Only what is certain is marked: a false mark takes a right day out of the
// answer, so wherever the words can be read in two ways, one reading that fits is enough.

import { bracketsOf, fullDays, type DayMark } from '../../shared/dayMark.js';
import { normalise } from '../../shared/normalise.js';
import { fromIranian, toIranian } from './iranian.js';
import { daysIn, readPhrase, yearsIn, type Reading, type Said } from './words.js';

export interface Checked {
  value: string;
  quote: string;
  /** The text the quote is from, and when it was written (unix seconds). */
  text: string;
  date: number;
}

export type Fault = Omit<DayMark, 'column'>;

const MS_PER_DAY = 86_400_000;
/** The place of a post isn't known, so its day may be the one before or after the day in UTC. */
const EDGE = 1;

const dayNumber = (iso: string): number => Date.parse(`${iso}T00:00:00Z`) / MS_PER_DAY;
const isDay = (iso: string): boolean => !Number.isNaN(dayNumber(iso)) && new Date(dayNumber(iso) * MS_PER_DAY).toISOString().startsWith(iso);

function inYear({ calendar, month, day }: Reading, year: number): string | null {
  if (calendar === 'iranian') return fromIranian(year, month, day);
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return isDay(iso) ? iso : null;
}

/** The last such day up to the post, and the next one from it, each with a day of tolerance. */
function around(reading: Reading, posted: string): string[] {
  const year = reading.calendar === 'iranian' ? toIranian(posted).year : Number(posted.slice(0, 4));
  const at = dayNumber(posted);
  // Outwards from the post's year, up to eight years away: between 2096 and 2104 there is no 29 February.
  const nearest = (step: 1 | -1, fits: (day: number) => boolean): string[] => {
    for (let y = year - step; Math.abs(y - year) <= 9; y += step) {
      const iso = inYear(reading, y);
      if (iso !== null && fits(dayNumber(iso))) return [iso];
    }
    return [];
  };
  return [...new Set([...nearest(-1, (d) => d <= at + EDGE), ...nearest(1, (d) => d >= at - EDGE)])];
}

const sameDays = (a: Said, b: Said): boolean =>
  a.readings.some((x) => b.readings.some((y) => x.calendar === y.calendar && x.month === y.month && x.day === y.day));

/**
 * The days the words can mean. Null when they can't be told: a year that stands elsewhere in the
 * quote may or may not be theirs.
 */
function meant(said: Said, of: Checked, posted: string): { days: string[]; year: boolean } | null {
  const inYears = (years: number[]) => ({
    days: [...new Set(said.readings.flatMap((r) => years.flatMap((y) => inYear(r, y) ?? [])))],
    year: true,
  });
  if (said.year !== undefined) return inYears([said.year]);
  const alike = (text: string) => daysIn(text).flatMap((d) => (d.year !== undefined && sameDays(d, said) ? [d.year] : []));
  // An anniversary: the same words with their year.
  const inQuote = alike(of.quote);
  if (inQuote.length > 0) return inYears(inQuote);
  if (yearsIn(of.quote).length > 0) return null;
  // Only a year in the post can add a day, and most posts write none.
  const elsewhere = /\p{Nd}{4}/u.test(of.text) ? inYears(alike(of.text)).days : [];
  return { days: [...new Set([...said.readings.flatMap((r) => around(r, posted)), ...elsewhere])], year: false };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const written = (iso: string, short = false): string => {
  const month = MONTHS[Number(iso.slice(5, 7)) - 1]!;
  return `${Number(iso.slice(8))} ${short ? month.slice(0, 3) : month} ${iso.slice(0, 4)}`;
};

const weekdayOf = (iso: string): number => new Date(dayNumber(iso) * MS_PER_DAY).getUTCDay();

const LEAD = 'The day doesn’t fit the post: it says';

/**
 * A weekday names the day in the post's own place, as the value does, so it has no tolerance: a
 * night that could make it another day ("شب جمعه") isn't read at all.
 */
function weekdayFault(claimed: string, weekday: number | undefined, words: string): Fault | null {
  if (weekday === undefined || weekdayOf(claimed) === weekday) return null;
  const is = `${written(claimed)} is a ${WEEKDAYS[weekdayOf(claimed)]}`;
  return { rule: 'weekday', words, expected: [], short: `${written(claimed, true)} is a ${WEEKDAYS[weekdayOf(claimed)]}`, long: `${LEAD} ${words}, and ${is}.` };
}

function dayFault(claimed: string, said: Said, { days, year }: { days: string[]; year: boolean }, words: string, posted: string): Fault {
  const iranian = said.readings.every((r) => r.calendar === 'iranian');
  // The same day and month in another year is a year's fault; anything else was converted wrongly.
  const sameDate = said.readings.some((r) => {
    const of = r.calendar === 'iranian' ? toIranian(claimed) : { month: Number(claimed.slice(5, 7)), day: Number(claimed.slice(8)) };
    return of.month === r.month && of.day === r.day;
  });
  const rule = iranian && (year || !sameDate) ? 'converted' : 'year';
  const nearest = [...days].sort((a, b) => Math.abs(dayNumber(a) - dayNumber(posted)) - Math.abs(dayNumber(b) - dayNumber(posted)))[0]!;
  const all = days.map((d) => written(d)).join(' or ');
  const long =
    year || rule === 'converted'
      ? `${LEAD} ${words}, which is ${all}.`
      : `${LEAD} ${words} without a year. Around the day of the post that is ${all}.`;
  return { rule, words, expected: days, short: `${said.year !== undefined ? 'the post says' : 'nearest to the post is'} ${written(nearest, true)}`, long };
}

/** Whether a day a quote names, without the model tying them, is so like the claimed one that it must be meant. */
function tied(claimed: string, days: string[]): boolean {
  const month = (iso: string) => Number(iso.slice(5, 7));
  return days.some((d) => d.slice(8) === claimed.slice(8) && [0, 1, 11].includes(Math.abs(month(d) - month(claimed))));
}

const unbracketed = (bracket: string) => bracket.slice(1, -1).trim();

/** The words of a value's bracket, as the post has them. */
interface Words {
  words: string;
  weekday?: number;
  said: Said[];
}

/**
 * What the bracket says, in the post's own words. A model often writes them translated or in other
 * digits: then the post's words for the same days stand in their place, and nothing of the bracket's
 * own, neither a year nor a weekday, is taken for the post's.
 */
function postsWords(bracket: string, { quote, text }: Checked): Words | null {
  const phrase = readPhrase(bracket);
  if (!phrase) return null;
  if (text.includes(bracket) || normalise(text).includes(normalise(bracket))) return { words: bracket, weekday: phrase.weekday, said: phrase.said };
  const found = phrase.said.map((said) => {
    for (const source of [quote, text]) {
      const day = daysIn(source).find((d) => !d.unsure && sameDays(d, said));
      if (day) return { day, words: source.slice(day.start, day.end) };
    }
    return null;
  });
  const [first] = found;
  if (!first || found.some((f) => !f)) return null;
  return { words: first.words, weekday: first.day.weekday, said: found.map((f) => f!.day) };
}

export function checkDay(of: Checked): Fault | null {
  const claimedDays = fullDays(of.value);
  const claimed = claimedDays[0];
  if (claimedDays.length !== 1 || !claimed || !isDay(claimed)) return null;
  const posted = new Date(of.date * 1000).toISOString().slice(0, 10);

  // A bracket with a full day holds the day of the post, not the post's words.
  const brackets = bracketsOf(of.value).filter((b) => !/\d{4}-\d{2}-\d{2}/.test(b));
  if (brackets.length > 1) return null;
  // A weekday that the model wrote beside the day, with nothing else.
  const outside = bracketsOf(of.value).reduce((v, b) => v.replace(b, ' '), of.value).replace(claimed, ' ');
  const beside = readPhrase(outside);
  const weekdayBeside = beside?.said.length === 0 ? beside.weekday : undefined;

  if (brackets.length === 1) {
    // Words that code doesn't know, or that aren't the post's.
    const bracket = postsWords(unbracketed(brackets[0]!), of);
    if (!bracket) return null;
    const { words, said } = bracket;
    const weekday = bracket.weekday ?? weekdayBeside;
    if (said.length === 0) return weekdayFault(claimed, weekday, words);
    const could = said.map((d) => meant(d, of, posted));
    const [first] = could;
    if (!first || could.some((c) => !c || c.days.length === 0)) return null;
    if (could.some((c) => c!.days.includes(claimed))) return weekdayFault(claimed, weekday, words);
    // Two ways of writing it that don't come to one day are two days: which one isn't known.
    const days = first.days.filter((d) => could.every((c) => c!.days.includes(d)));
    return days.length > 0 ? dayFault(claimed, said[0]!, { days, year: could.some((c) => c!.year) }, words, posted) : null;
  }

  const said = daysIn(of.quote);
  if (said.some((d) => d.unsure)) return null;
  const read = said.map((d) => ({ said: d, could: meant(d, of, posted), words: of.quote.slice(d.start, d.end) }));
  const fitting = read.find((r) => r.could?.days.includes(claimed));
  if (fitting) return weekdayFault(claimed, fitting.said.weekday ?? weekdayBeside, fitting.words);
  const [first] = read;
  if (!first || read.some((r) => !sameDays(r.said, first.said) || r.said.year !== first.said.year)) {
    return null;
  }
  if (!first.could || !tied(claimed, first.could.days)) return null;
  return dayFault(claimed, first.said, first.could, first.words, posted);
}

/** A value with the post's words where the day was, for a request that mustn't have the day. */
export function inPostsWords(value: string, words: string): string {
  const [claimed] = fullDays(value);
  const bare = bracketsOf(value).reduce((v, b) => v.replace(b, ' '), value).replace(claimed!, ' ');
  const beside = readPhrase(bare);
  if (!/[\p{L}\d]/u.test(bare) || beside?.said.length === 0) return words;
  return bracketsOf(value)
    .filter((b) => readPhrase(unbracketed(b)) !== null)
    .reduce((v, b) => v.replace(b, ''), value)
    .replace(claimed!, words)
    .trim();
}
