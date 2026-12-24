// Reading the days that a post names, in the languages the app knows. No model, no database. What
// code can't read for certain stays unread: a day that is missed costs less than a false mark.

import { normalise, normaliseWithPlaces } from '../../shared/normalise.js';

export type CalendarName = 'gregorian' | 'iranian';

/** One way to read a day and a month. */
export interface Reading {
  calendar: CalendarName;
  month: number;
  day: number;
}

export interface Said {
  /** Digits alone can be read in two ways; if one of them fits, it fits. */
  readings: Reading[];
  year?: number;
  /** 0 is Sunday. */
  weekday?: number;
  /** Where it stands in the text. */
  start: number;
  end: number;
  /** A part of a range or list of days, or a form code doesn't know. */
  unsure: boolean;
}

interface Token {
  t: string;
  /** Places in the normalised text. */
  s: number;
  e: number;
}

/** Month names from January or Farvardin; `|` separates spellings and cases. */
const MONTHS: [CalendarName, string[]][] = [
  // Iranian, in Persian and Arabic letters, and in Latin ones as commonly spelled. The Afghan names
  // are left out: they are everyday words (سرطان, میزان, جدی) and can't be told apart for certain.
  ['iranian', ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد|امرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند|اسپند']],
  // English
  ['gregorian', ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']],
  ['gregorian', ['jan', 'feb', 'mar', 'apr', '', 'jun', 'jul', 'aug', 'sep|sept', 'oct', 'nov', 'dec']],
  // Russian, all cases
  ['gregorian', ['январь|января|январе|январю|январем', 'февраль|февраля|феврале|февралю|февралем', 'март|марта|марте|марту|мартом', 'апрель|апреля|апреле|апрелю|апрелем', 'май|мая|мае|маю|маем', 'июнь|июня|июне|июню|июнем', 'июль|июля|июле|июлю|июлем', 'август|августа|августе|августу|августом', 'сентябрь|сентября|сентябре|сентябрю|сентябрем', 'октябрь|октября|октябре|октябрю|октябрем', 'ноябрь|ноября|ноябре|ноябрю|ноябрем', 'декабрь|декабря|декабре|декабрю|декабрем']],
  // Persian names of the Gregorian months
  ['gregorian', ['ژانویه', 'فوریه', 'مارس|مارچ', 'آوریل|اپریل', 'مه|می', 'ژوئن|جون', 'ژوئیه|جولای|ژولای', 'اوت|آگوست|اگست', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر']],
  // Arabic. آب (August in the Levant) is also water and, in Persian, father.
  ['gregorian', ['يناير', 'فبراير', '', 'أبريل|ابريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']],
  ['gregorian', ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', '', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول']],
  // Ukrainian
  ['gregorian', ['січень|січня|січні', 'лютий|лютого|лютому', 'березень|березня|березні', 'квітень|квітня|квітні', 'травень|травня|травні', 'червень|червня|червні', 'липень|липня|липні', 'серпень|серпня|серпні', 'вересень|вересня|вересні', 'жовтень|жовтня|жовтні', 'листопад|листопада|листопаді', 'грудень|грудня|грудні']],
  // Spanish, German, French, Italian, Portuguese, Polish, Dutch, Turkish
  ['gregorian', ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre|setiembre', 'octubre', 'noviembre', 'diciembre']],
  ['gregorian', ['januar|jänner', 'februar', 'märz', '', 'mai', 'juni', 'juli', '', '', 'oktober', '', 'dezember']],
  ['gregorian', ['janvier', 'février', 'mars', 'avril', '', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']],
  ['gregorian', ['gennaio', 'febbraio', '', 'aprile', 'maggio', 'giugno', 'luglio', '', 'settembre', 'ottobre', '', 'dicembre']],
  ['gregorian', ['janeiro', 'fevereiro', 'março', '', 'maio', 'junho', 'julho', '', 'setembro', 'outubro', 'novembro', 'dezembro']],
  ['gregorian', ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia']],
  ['gregorian', ['januari', 'februari', 'maart', '', 'mei', '', '', 'augustus', '', '', '', '']],
  ['gregorian', ['ocak', 'şubat', 'mart', 'nisan', 'mayıs', 'haziran', 'temmuz', 'ağustos', 'eylül', 'ekim', 'kasım', 'aralık']],
];
const LATIN_IRANIAN = ['farvardin', 'ordibehesht', 'khordad', 'tir', 'mordad|amordad', 'shahrivar', 'mehr', 'aban', 'azar', 'dey|dei', 'bahman', 'esfand|espand'];

/** Sunday first. */
const WEEKDAYS: string[] = [
  'sunday|یکشنبه|یک شنبه|الأحد|يوم أحد|воскресенье|воскресенья|неділя|неділю|domingo|sonntag|dimanche|domenica|niedziela|niedzielę|zondag|pazar',
  'monday|دوشنبه|دو شنبه|الاثنين|الإثنين|понедельник|понедельника|понеділок|понеділка|lunes|montag|lundi|lunedì|segunda-feira|poniedziałek|maandag|pazartesi',
  'tuesday|سه‌شنبه|سه شنبه|الثلاثاء|вторник|вторника|вівторок|вівторка|martes|dienstag|mardi|martedì|terça-feira|wtorek|dinsdag|salı',
  'wednesday|چهارشنبه|چهار شنبه|الأربعاء|среда|среду|среды|середа|середу|miércoles|mittwoch|mercredi|mercoledì|quarta-feira|środa|środę|woensdag|çarşamba',
  'thursday|پنجشنبه|پنج شنبه|الخميس|четверг|четверга|четвер|jueves|donnerstag|jeudi|giovedì|quinta-feira|czwartek|donderdag|perşembe',
  'friday|جمعه|الجمعة|пятница|пятницу|пятницы|п\'ятниця|п\'ятницю|viernes|freitag|vendredi|venerdì|sexta-feira|piątek|vrijdag|cuma',
  'saturday|شنبه|السبت|суббота|субботу|субботы|субота|суботу|sábado|samstag|samedi|sabato|sobota|sobotę|zaterdag|cumartesi',
];

/** Words that change nothing about which day is meant. */
const FILLERS = new Set(
  'on the of in this next last coming today yesterday tomorrow de del di el la le il в во на у года год г сегодня вчера завтра روز در مورخ تاریخ امروز دیروز فردا این ماه ه ش هجری شمسی خورشیدی میلادی سال في يوم اليوم أمس غدا بتاريخ am der den dem em no na op w dnia günü'
    .split(' ')
    .map(normalise),
);
/** Before a weekday, these mean the evening of the day before. */
const NIGHT = new Set(['شب', 'ليلة', 'بامداد'].map(normalise));
/** Between two numbers, these make a range or a list. */
const JOINS = new Set(['-', '–', '—', '/', ',', '،', '&', 'and', 'to', 'bis', 'à', 'al', 'y', 'e', 'och', 'и', 'по', 'и/или', 'و', 'تا', 'إلى'].map(normalise));
/** Behind a number of a day. */
const ORDINAL = new Set(['st', 'nd', 'rd', 'th', 'er', 'e', 'o', 'го', 'е', 'ام', 'م'].map(normalise));
/** Between a day and its month, and a month and its year. */
const OF = new Set(['of', 'de', 'del', 'di'].map(normalise));
const YEAR_WORD = new Set(['года', 'году', 'год', 'г', 'ه', 'ش', 'شمسی', 'خورشیدی', 'میلادی', 'м', 'р'].map(normalise));

const words = (text: string) => normalise(text).match(/\p{L}+(?:'\p{L}+)?|\d+|\S/gu) ?? [];
const keyOf = (text: string) => words(text).join(' ');

interface Month {
  calendar: CalendarName;
  month: number;
}
const monthNames = new Map<string, Month>();
const latinIranian = new Map<string, Month>();
for (const [calendar, names] of MONTHS) {
  names.forEach((spellings, i) => {
    for (const name of spellings.split('|').filter(Boolean)) {
      const month = { calendar, month: i + 1 };
      monthNames.set(keyOf(name), month);
      if (calendar === 'iranian') monthNames.set(keyOf(`${name}‌ماه`), month);
    }
  });
}
LATIN_IRANIAN.forEach((spellings, i) => {
  for (const name of spellings.split('|')) latinIranian.set(name, { calendar: 'iranian', month: i + 1 });
});
const weekdays = new Map<string, number>(WEEKDAYS.flatMap((all, day) => all.split('|').map((name): [string, number] => [keyOf(name), day])));
/** What a name can begin with, so that most words of a long post are passed over at once. */
const firstWords = (names: ReadonlyMap<string, unknown>) => new Set([...names.keys()].map((name) => name.split(' ')[0]!));
const FIRST = new Map<ReadonlyMap<string, unknown>, Set<string>>([
  [monthNames, firstWords(monthNames)],
  [weekdays, firstWords(weekdays)],
]);
/** The longest name in words. */
const LONGEST = 3;

/** The words of a text that some of its characters make, and where they are. */
function tokensOf(text: string) {
  const normalised = normaliseWithPlaces(text);
  const tokens: Token[] = [...normalised.text.matchAll(/\p{L}+(?:'\p{L}+)?|\d+|\S/gu)].map((m) => ({ t: m[0], s: m.index, e: m.index + m[0].length }));
  const at = (token: Token) => normalised.original(token.s, token.e);
  return { tokens, at };
}

const isNumber = (t: Token | undefined): boolean => t !== undefined && /^\d+$/.test(t.t);
const yearIn = (calendar: CalendarName, t: Token | undefined): number | undefined => {
  if (!t || !/^\d{4}$/.test(t.t)) return undefined;
  const year = Number(t.t);
  return (calendar === 'iranian' ? year >= 1300 && year < 1500 : year >= 1900 && year < 2100) ? year : undefined;
};
export const isYear = (t: string): boolean => /^(1[34]\d\d|19\d\d|20\d\d)$/.test(t);

interface Found extends Said {
  /** The tokens it is made of, `to` excluded. */
  from: number;
  to: number;
}

/** A name of at most `LONGEST` words that starts at `i`. */
function nameAt<T>(tokens: Token[], i: number, names: ReadonlyMap<string, T>): { value: T; to: number } | null {
  if (!FIRST.get(names)!.has(tokens[i]?.t ?? '')) return null;
  for (let length = Math.min(LONGEST, tokens.length - i); length > 0; length--) {
    const value = names.get(tokens.slice(i, i + length).map((t) => t.t).join(' '));
    if (value !== undefined) return { value, to: i + length };
  }
  return null;
}

/** The weekday that stands just before `i`, past a comma. */
function weekdayBefore(tokens: Token[], i: number): { day: number; from: number } | null {
  let end = i;
  if (tokens[end - 1]?.t === ',' || tokens[end - 1]?.t === '،') end--;
  for (let length = Math.min(LONGEST, end); length > 0; length--) {
    const day = weekdays.get(tokens.slice(end - length, end).map((t) => t.t).join(' '));
    if (day !== undefined) return NIGHT.has(tokens[end - length - 1]?.t ?? '') ? null : { day, from: end - length };
  }
  return null;
}

function weekdayAfter(tokens: Token[], i: number): { day: number; to: number } | null {
  let from = i;
  if ([',', '،', '('].includes(tokens[from]?.t ?? '')) from++;
  const found = nameAt(tokens, from, weekdays);
  return found ? { day: found.value, to: found.to } : null;
}

/** Whether a number joined to the one at `i` makes a range or list of it. */
const joined = (tokens: Token[], i: number): boolean => JOINS.has(tokens[i - 1]?.t ?? '') && isNumber(tokens[i - 2]) && tokens[i - 2]!.t.length <= 2;

/** Days that are written with a month's name. */
function named(text: string, tokens: Token[], at: (t: Token) => [number, number], alone: boolean): Found[] {
  const found: Found[] = [];
  const upper = (t: Token) => {
    const c = text.slice(at(t)[0]).match(/^./u)?.[0] ?? '';
    return c !== c.toLowerCase();
  };
  for (let i = 0; i < tokens.length; i++) {
    let name = nameAt(tokens, i, monthNames);
    if (!name) {
      const latin = latinIranian.get(tokens[i]!.t);
      // "mehr" and "dei" are words of other languages; as months they are written with a capital.
      if (latin && upper(tokens[i]!)) name = { value: latin, to: i + 1 };
    }
    if (!name) continue;
    const { calendar, month } = name.value;
    const word = tokens[i]!.t;
    if ((word === 'may' || word === 'march') && !upper(tokens[i]!)) continue;
    let to = name.to;
    if (tokens[to]?.t === 'ماه') to++;

    // The day stands before the month, or else after it.
    let day: number | null = null;
    let dayAt = i - 1;
    if (tokens[dayAt] && OF.has(tokens[dayAt]!.t)) dayAt--;
    if (tokens[dayAt] && (ORDINAL.has(tokens[dayAt]!.t) || tokens[dayAt]!.t === '.')) dayAt--;
    if (tokens[dayAt]?.t === '-') dayAt--;
    let from = dayAt;
    if (isNumber(tokens[dayAt]) && tokens[dayAt]!.t.length <= 2) day = Number(tokens[dayAt]!.t);
    else if (isNumber(tokens[to]) && tokens[to]!.t.length <= 2) {
      day = Number(tokens[to]!.t);
      from = i;
      dayAt = to;
      to++;
      if (tokens[to] && ORDINAL.has(tokens[to]!.t)) to++;
    }
    if (day === null || day < 1 || day > 31) continue;
    let unsure = from === i ? ['-', '–', '/'].includes(tokens[to]?.t ?? '') && isNumber(tokens[to + 1]) : joined(tokens, from);

    // مه and می are also "fog" and a part of verbs: a month only with more beside it, or in a bracket.
    let next = to;
    if ([',', '،', '.'].includes(tokens[next]?.t ?? '') && isNumber(tokens[next + 1])) next++;
    if (tokens[next] && OF.has(tokens[next]!.t)) next++;
    const year = yearIn(calendar, tokens[next]);
    if (year !== undefined) {
      to = next + 1;
      while (tokens[to] && (YEAR_WORD.has(tokens[to]!.t) || tokens[to]!.t === '.')) to++;
    } else if (from !== i && next === to && isNumber(tokens[next]) && tokens[next]!.t.length !== 1) unsure = true;
    if (!alone && year === undefined && (word === 'مه' || word === 'می') && tokens[name.to]?.t !== 'ماه') continue;

    const before = weekdayBefore(tokens, from);
    const after = before ? null : weekdayAfter(tokens, to);
    found.push({
      readings: [{ calendar, month, day }],
      year,
      weekday: before?.day ?? after?.day,
      from: before?.from ?? from,
      to: after?.to ?? to,
      start: 0,
      end: 0,
      unsure,
    });
    i = to - 1;
  }
  return found;
}

/** Days written in digits alone. Without a year they are read only where they are known to be a day. */
function digits(text: string, tokens: Token[], at: (t: Token) => [number, number], alone: boolean): Found[] {
  const found: Found[] = [];
  const touches = (a: number, b: number) => at(tokens[a]!)[1] === at(tokens[b]!)[0];
  // A post in Arabic letters may count in the Iranian calendar.
  const arabic = /\p{Script=Arabic}/u.test(text);
  const read = (calendar: CalendarName, month: number, day: number): Reading[] => (month >= 1 && month <= 12 && day >= 1 && day <= 31 ? [{ calendar, month, day }] : []);
  for (let i = 0; i < tokens.length; i++) {
    const sep = tokens[i + 1]?.t;
    if (!isNumber(tokens[i]) || !(sep === '.' || sep === '/' || sep === '-') || !isNumber(tokens[i + 2]) || !touches(i, i + 1) || !touches(i + 1, i + 2)) continue;
    const three = tokens[i + 3]?.t === sep && isNumber(tokens[i + 4]) && touches(i + 2, i + 3) && touches(i + 3, i + 4);
    const [a, b, c] = [tokens[i]!.t, tokens[i + 2]!.t, three ? tokens[i + 4]!.t : ''];
    let readings: Reading[] = [];
    let year: number | undefined;
    let to = i + (three ? 5 : 3);
    const calendarOf = (y: string): CalendarName => (Number(y) < 1500 ? 'iranian' : 'gregorian');
    if (three && a.length === 4 && isYear(a) && b.length <= 2 && c.length <= 2) {
      year = Number(a);
      readings = read(calendarOf(a), Number(b), Number(c));
    } else if (three && c.length === 4 && isYear(c) && a.length <= 2 && b.length <= 2) {
      year = Number(c);
      readings = [...read(calendarOf(c), Number(b), Number(a)), ...read(calendarOf(c), Number(a), Number(b))];
    } else if (!three && alone && a.length <= 2 && b.length <= 2 && sep !== '-') {
      const calendars: CalendarName[] = arabic ? ['gregorian', 'iranian'] : ['gregorian'];
      readings = calendars.flatMap((calendar) => [...read(calendar, Number(b), Number(a)), ...read(calendar, Number(a), Number(b))]);
      if (tokens[to]?.t === '.') to++;
    }
    if (readings.length === 0) continue;
    const before = weekdayBefore(tokens, i);
    const after = before ? null : weekdayAfter(tokens, to);
    found.push({ readings, year, weekday: before?.day ?? after?.day, from: before?.from ?? i, to: after?.to ?? to, start: 0, end: 0, unsure: joined(tokens, i) });
    i = to - 1;
  }
  return found;
}

function find(text: string, tokens: Token[], at: (t: Token) => [number, number], alone: boolean): Found[] {
  return [...named(text, tokens, at, alone), ...digits(text, tokens, at, alone)]
    .sort((a, b) => a.from - b.from)
    .map((f) => ({ ...f, start: at(tokens[f.from]!)[0], end: at(tokens[f.to - 1]!)[1] }));
}

/** More than a weekday, a month and a year take on either side of a number. */
const AROUND = 60;

/** The stretches of a text in which a day can stand: without a digit there is none, and most of a post has none. */
function nearDigits(text: string): [number, number][] {
  const pieces: [number, number][] = [];
  for (const { index, 0: digits } of text.matchAll(/\p{Nd}+/gu)) {
    let from = Math.max(0, index - AROUND);
    let to = Math.min(text.length, index + digits.length + AROUND);
    // A word is never cut.
    while (from > 0 && !/\s/.test(text[from - 1]!)) from--;
    while (to < text.length && !/\s/.test(text[to]!)) to++;
    const last = pieces.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else pieces.push([from, to]);
  }
  return pieces;
}

/** A post is asked about once for each of its findings, and its quotes come back too. */
const read = new Map<string, Said[]>();

/** The days a running text names. */
export function daysIn(text: string): Said[] {
  let days = read.get(text);
  if (!days) {
    days = nearDigits(text).flatMap(([from, to]) => {
      const piece = text.slice(from, to);
      const { tokens, at } = tokensOf(piece);
      return find(piece, tokens, at, false).map((d) => ({ ...d, start: d.start + from, end: d.end + from }));
    });
    if (read.size >= 5_000) read.clear();
    read.set(text, days);
  }
  return days;
}

export const yearsIn = (text: string): number[] => words(text).filter(isYear).map(Number);

export interface Phrase {
  /** A phrase may name its day in two calendars. */
  said: Said[];
  weekday?: number;
}

/**
 * What a phrase says that should be a day and nothing else, such as the post's words in brackets: the
 * day, also twice over in two calendars, and a weekday. Null when it holds anything code doesn't know.
 */
export function readPhrase(phrase: string): Phrase | null {
  let known = phrases.get(phrase);
  if (known === undefined) {
    known = phraseOf(phrase);
    if (phrases.size >= 5_000) phrases.clear();
    phrases.set(phrase, known);
  }
  return known;
}

const phrases = new Map<string, Phrase | null>();

function phraseOf(phrase: string): Phrase | null {
  const { tokens, at } = tokensOf(phrase);
  const said = find(phrase, tokens, at, true);
  if (said.some((d) => d.unsure)) return null;
  const given = new Set(said.flatMap((d) => (d.weekday === undefined ? [] : [d.weekday])));
  for (let i = 0; i < tokens.length; ) {
    const inside = said.find((d) => (d as Found).from === i) as Found | undefined;
    if (inside) {
      i = inside.to;
      continue;
    }
    const day = nameAt(tokens, i, weekdays);
    if (day) {
      if (NIGHT.has(tokens[i - 1]?.t ?? '')) return null;
      given.add(day.value);
      i = day.to;
    } else if (FILLERS.has(tokens[i]!.t) || /^[^\p{L}\d]$/u.test(tokens[i]!.t)) i++;
    else return null;
  }
  if (given.size > 1 || (said.length === 0 && given.size === 0)) return null;
  return { said, weekday: [...given][0] };
}
