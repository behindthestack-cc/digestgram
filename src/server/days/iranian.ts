// The Iranian (solar Hijri) calendar, by the arithmetic of the 33-year cycle. Code of its own, so that
// what the app marks doesn't depend on which calendar data Node was built with. Compared day by day
// with Node's `persian` calendar for 1395 to 1410 (2016 to 2031) and, by hand, for 1300 to 1440.

export interface CalendarDay {
  year: number;
  month: number;
  day: number;
}

const MS_PER_DAY = 86_400_000;
/** 1 Farvardin 1403 was 20 March 2024. */
const ANCHOR_YEAR = 1403;
const ANCHOR = Date.UTC(2024, 2, 20) / MS_PER_DAY;
const LEAP_IN_CYCLE = new Set([1, 5, 9, 13, 17, 22, 26, 30]);

const isLeap = (year: number): boolean => LEAP_IN_CYCLE.has(((year % 33) + 33) % 33);

const monthLength = (year: number, month: number): number => (month <= 6 ? 31 : month <= 11 || isLeap(year) ? 30 : 29);

/** The day number (days since 1970) of 1 Farvardin. */
function firstOf(year: number): number {
  let at = ANCHOR;
  for (let y = ANCHOR_YEAR; y < year; y++) at += isLeap(y) ? 366 : 365;
  for (let y = year; y < ANCHOR_YEAR; y++) at -= isLeap(y) ? 366 : 365;
  return at;
}

const isoOf = (dayNumber: number): string => new Date(dayNumber * MS_PER_DAY).toISOString().slice(0, 10);

/** The day as YYYY-MM-DD of the Gregorian calendar; null where the Iranian calendar has no such day. */
export function fromIranian(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1 || day > monthLength(year, month)) return null;
  const before = month <= 6 ? (month - 1) * 31 : 186 + (month - 7) * 30;
  return isoOf(firstOf(year) + before + day - 1);
}

export function toIranian(iso: string): CalendarDay {
  const at = Date.parse(`${iso}T00:00:00Z`) / MS_PER_DAY;
  let year = Number(iso.slice(0, 4)) - 621;
  if (at < firstOf(year)) year--;
  let left = at - firstOf(year);
  let month = 1;
  while (left >= monthLength(year, month)) left -= monthLength(year, month++);
  return { year, month, day: left + 1 };
}
