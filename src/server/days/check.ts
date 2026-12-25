// Whether a day that a model wrote into a finding fits what the post says (#150). Pure: a value, the
// finding's quote and a text with its date go in, and nothing or what code worked out comes out.
// Nothing is changed. Only what is certain is marked: a false mark takes a right day out of the
// answer, so wherever the words can be read in two ways, one reading that fits is enough.

import { bracketsOf, fullDays, type DayMark } from '../../shared/dayMark.js';
import { normalise } from '../../shared/normalise.js';
import { fromIranian, toIranian } from './iranian.js';
import { daysIn, readPhrase, speaksOfAnotherYear, yearsIn, type Reading, type Said } from './words.js';

/** A text beside the one a day is from, and when it was written (unix seconds). */
export interface Beside {
  text: string;
  date: number;
}

export interface Checked {
  value: string;
  quote: string;
  /** The text the quote is from, and when it was written (unix seconds). */
  text: string;
  date: number;
  /**
   * Set for a finding from a comment (#125), whose are then the quote, text and date: the post it
   * stands under and the comment it answers, which the reader had in front of it too. They can only
   * explain a day, never be what it is compared with.
   */
  under?: Beside[];
}

export type Fault = Omit<DayMark, 'column'>;

const MS_PER_DAY = 86_400_000;
/** The place of a post isn't known, so its day may be the one before or after the day in UTC. */
const EDGE = 1;

const dayIn = (unix: number): string => new Date(unix * 1000).toISOString().slice(0, 10);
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

/** Whether the words name this day in some year. */
function sameDate(iso: string, { readings }: Said): boolean {
  const gregorian = { month: Number(iso.slice(5, 7)), day: Number(iso.slice(8)) };
  return readings.some((r) => {
    const { month, day } = r.calendar === 'iranian' ? toIranian(iso) : gregorian;
    return month === r.month && day === r.day;
  });
}

/** Every place where the quote names this day, or else where the post does. */
function placesOf(said: Said, { quote, text }: Checked): { places: Said[]; source: string } {
  const inQuote = daysIn(quote).filter((d) => sameDays(d, said));
  return inQuote.length > 0 ? { places: inQuote, source: quote } : { places: daysIn(text).filter((d) => sameDays(d, said)), source: text };
}

interface Meant {
  days: string[];
  /** Whether the post gives the year with the day. */
  year: boolean;
}

/**
 * The days the words can mean. Null when they can't be told: a year that stands elsewhere in the
 * quote may or may not be theirs.
 */
function meant(said: Said, of: Checked, posted: string): Meant | null {
  const inYears = (years: number[]) => [...new Set(said.readings.flatMap((r) => years.flatMap((y) => inYear(r, y) ?? [])))];
  if (said.year !== undefined) return { days: inYears([said.year]), year: true };
  const { places } = placesOf(said, of);
  const years = places.flatMap((d) => d.year ?? []);
  if (years.length === 0 && yearsIn(of.quote).length > 0) return null;
  // The bracket left out the year that the post gives.
  if (years.length > 0 && years.length === places.length) return { days: inYears(years), year: true };
  return { days: [...new Set([...said.readings.flatMap((r) => around(r, posted)), ...inYears(years)])], year: false };
}

/**
 * Whether the post speaks elsewhere of the year of the claimed day: by its number or in words such as
 * "last year", or because a day that has its year tells of the same time ("On 3 May 2019 … On 5 May").
 */
function yearElsewhere(claimed: string, text: string): boolean {
  const dated = daysIn(text).filter((d) => d.year !== undefined);
  const sameTime = dated.some((d) =>
    d.readings.some((r) => {
      const iso = inYear(r, d.year!);
      const after = iso === null ? NaN : dayNumber(claimed) - dayNumber(iso);
      return after >= -31 && after <= 366;
    }),
  );
  if (sameTime) return true;
  const rest = dated.reduceRight((left, d) => `${left.slice(0, d.start)} ${left.slice(d.end)}`, text);
  const iranian = String(toIranian(claimed).year);
  return speaksOfAnotherYear(rest, [claimed.slice(0, 4), iranian, iranian.slice(2)]);
}

/**
 * Whether the claimed day can be the one the words mean. Without a year beside the words, it can also
 * be the same day of a year that the post speaks of elsewhere, or that its weekday belongs to.
 */
function fits(claimed: string, said: Said, { days, year }: Meant, of: Checked): boolean {
  if (days.includes(claimed)) return true;
  if (year || !sameDate(claimed, said)) return false;
  return (
    placesOf(said, of).places.some((d) => d.weekday === weekdayOf(claimed)) ||
    yearElsewhere(claimed, of.text) ||
    (of.under ?? []).some(({ text, date }) => said.readings.some((r) => around(r, dayIn(date)).includes(claimed)) || yearElsewhere(claimed, text))
  );
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const written = (iso: string, short = false): string => {
  const month = MONTHS[Number(iso.slice(5, 7)) - 1]!;
  return `${Number(iso.slice(8))} ${short ? month.slice(0, 3) : month} ${iso.slice(0, 4)}`;
};

const weekdayOf = (iso: string): number => new Date(dayNumber(iso) * MS_PER_DAY).getUTCDay();

/** What the day is compared with. */
const sourceOf = (of: Checked): 'post' | 'comment' => (of.under === undefined ? 'post' : 'comment');
const lead = (of: Checked): string => `The day doesn’t fit the ${sourceOf(of)}: it says`;

/**
 * A weekday names the day in the post's own place, as the value does, so it has no tolerance: a
 * night that could make it another day ("شب جمعه") isn't read at all.
 */
function weekdayFault(claimed: string, weekday: number | undefined, words: string, of: Checked): Fault | null {
  if (weekday === undefined || weekdayOf(claimed) === weekday) return null;
  const is = `${written(claimed)} is a ${WEEKDAYS[weekdayOf(claimed)]}`;
  return { rule: 'weekday', words, expected: [], short: `${written(claimed, true)} is a ${WEEKDAYS[weekdayOf(claimed)]}`, long: `${lead(of)} ${words}, and ${is}.` };
}

function dayFault(claimed: string, said: Said, { days, year }: Meant, words: string, posted: string, of: Checked): Fault {
  const iranian = said.readings.every((r) => r.calendar === 'iranian');
  // The same day and month in another year is a year's fault; anything else was converted wrongly.
  const rule = iranian && (year || !sameDate(claimed, said)) ? 'converted' : 'year';
  const nearest = [...days].sort((a, b) => Math.abs(dayNumber(a) - dayNumber(posted)) - Math.abs(dayNumber(b) - dayNumber(posted)))[0]!;
  const all = days.map((d) => written(d)).join(' or ');
  const long =
    words === all
      ? `${lead(of)} ${words}.`
      : year || rule === 'converted'
        ? `${lead(of)} ${words}, which is ${all}.`
        : `${lead(of)} ${words} without a year. Around the day of the ${sourceOf(of)} that is ${all}.`;
  return { rule, words, expected: days, short: `${year ? `the ${sourceOf(of)} says` : `nearest to the ${sourceOf(of)} is`} ${written(nearest, true)}`, long };
}

const unbracketed = (bracket: string) => bracket.slice(1, -1).trim();

/** The words of a value's bracket, as the post has them. */
interface Words {
  words: string;
  weekday?: number;
  said: Said[];
}

/** Whether the phrase stands in the text, and not as a part of a longer number ("5 May" in "15 May"). */
function standsIn(text: string, phrase: string): boolean {
  if (!text.includes(phrase)) [text, phrase] = [normalise(text), normalise(phrase)];
  const pieces = text.split(phrase);
  const cut = (before: string, after: string) => /\p{Nd}$/u.test(before) && /^\p{Nd}/u.test(after);
  return pieces.slice(1).some((after, i) => !cut(pieces[i]!, phrase) && !cut(phrase, after));
}

/**
 * What the bracket says, in the post's own words. A model often writes them translated or in other
 * digits: then the post's words for the same days stand in their place, and nothing of the bracket's
 * own, neither a year nor a weekday, is taken for the post's.
 */
function postsWords(bracket: string, of: Checked): Words | null {
  const phrase = readPhrase(bracket, of.text);
  if (!phrase) return null;
  if (standsIn(of.text, bracket)) return { words: bracket, weekday: phrase.weekday, said: phrase.said };
  const found = phrase.said.map((said) => {
    const { places: all, source } = placesOf(said, of);
    const places = all.filter((d) => !d.unsure);
    const day = places.find((d) => d.year === undefined) ?? places[0];
    if (!day) return null;
    // Which year it is follows from all its places, and so does nothing about the weekday of one of them.
    return { said: { ...day, year: undefined }, weekday: places.length === 1 ? day.weekday : undefined, words: source.slice(day.start, day.end) };
  });
  const [first] = found;
  if (!first || found.some((f) => !f)) return null;
  return { words: first.words, weekday: first.weekday, said: found.map((f) => f!.said) };
}

export function checkDay(of: Checked): Fault | null {
  const [claimed, ...others] = fullDays(of.value);
  // A day of the Iranian or the lunar calendar can be written like one of ours.
  if (!claimed || others.length > 0 || !isDay(claimed) || Number(claimed.slice(0, 4)) < 1500) return null;
  const posted = dayIn(of.date);

  // A bracket with a full day holds the day of the post, not the post's words.
  const brackets = bracketsOf(of.value).filter((b) => !/\d{4}-\d{2}-\d{2}/.test(b));
  if (brackets.length > 1) return null;

  if (brackets.length === 1) {
    // Words that code doesn't know, or that aren't the post's.
    const bracket = postsWords(unbracketed(brackets[0]!), of);
    if (!bracket) return null;
    const { words, weekday, said } = bracket;
    if (said.length === 0) return weekdayFault(claimed, weekday, words, of);
    const could = said.map((d) => meant(d, of, posted));
    const [first] = could;
    if (!first || could.some((c) => !c || c.days.length === 0)) return null;
    if (could.some((c, i) => fits(claimed, said[i]!, c!, of))) return weekdayFault(claimed, weekday, words, of);
    // Two ways of writing it that don't come to one day are two days: which one isn't known.
    const days = first.days.filter((d) => could.every((c) => c!.days.includes(d)));
    return days.length > 0 ? dayFault(claimed, said[0]!, { days, year: could.some((c) => c!.year) }, words, posted, of) : null;
  }

  const said = daysIn(of.quote);
  if (said.some((d) => d.unsure)) return null;
  const read = said.map((d) => ({ said: d, could: meant(d, of, posted), words: of.quote.slice(d.start, d.end) }));
  const fitting = read.find((r) => r.could && fits(claimed, r.said, r.could, of));
  if (fitting) return weekdayFault(claimed, fitting.said.weekday, fitting.words, of);
  const [first] = read;
  if (!first?.could || first.could.days.length === 0 || read.some((r) => !sameDays(r.said, first.said) || r.said.year !== first.said.year)) return null;
  // The model didn't say which words it means. Only the same date in another year must be them: "freed
  // a month after 5 May" gives a day that the quote doesn't name. A day around the post may also be the
  // anniversary of the one that is named with its year.
  if (!sameDate(claimed, first.said) || first.said.readings.some((r) => around(r, posted).includes(claimed))) return null;
  return dayFault(claimed, first.said, first.could, first.words, posted, of);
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
    .replace(claimed!, () => words)
    .trim();
}

/**
 * Another text of the same finding, such as its translation, with the post's words wherever it names
 * the wrong day too: as YYYY-MM-DD or written out, and without its year where the post has no such date.
 */
export function withoutDay(text: string, claimed: string, words: string): string {
  const [, month, day] = claimed.split('-').map(Number);
  const inPost = daysIn(words).some((d) => sameDate(claimed, d)) || readPhrase(words)?.said.some((d) => sameDate(claimed, d));
  const isIt = (d: Said) =>
    d.year === undefined
      ? !inPost && d.readings.some((r) => r.calendar === 'gregorian' && r.month === month && r.day === day)
      : d.readings.some((r) => inYear(r, d.year!) === claimed);
  return daysIn(text)
    .filter(isIt)
    .reduceRight((left, d) => left.slice(0, d.start) + words + left.slice(d.end), text)
    .replaceAll(claimed, () => words);
}
