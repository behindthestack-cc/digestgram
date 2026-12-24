import { describe, expect, it } from 'vitest';
import { fromIranian, toIranian } from '../src/server/days/iranian.js';

/** 1 Farvardin of each year, and whether the year has a 30 Esfand. */
const YEARS: [year: number, first: string, leap: boolean][] = [
  [1395, '2016-03-20', true],
  [1396, '2017-03-21', false],
  [1397, '2018-03-21', false],
  [1398, '2019-03-21', false],
  [1399, '2020-03-20', true],
  [1400, '2021-03-21', false],
  [1401, '2022-03-21', false],
  [1402, '2023-03-21', false],
  [1403, '2024-03-20', true],
  [1404, '2025-03-21', false],
  [1405, '2026-03-21', false],
  [1406, '2027-03-21', false],
  [1407, '2028-03-20', false],
  [1408, '2029-03-20', true],
  [1409, '2030-03-21', false],
  [1410, '2031-03-21', false],
];

describe('the Iranian calendar', () => {
  it.each(YEARS)('%i begins on %s', (year, first, leap) => {
    expect(fromIranian(year, 1, 1)).toBe(first);
    expect(fromIranian(year, 12, 30) !== null).toBe(leap);
  });

  it('knows days in the middle of a year', () => {
    expect(fromIranian(1405, 10, 5)).toBe('2026-12-26');
    expect(fromIranian(1357, 11, 22)).toBe('1979-02-11');
  });

  it('refuses a day that does not exist', () => {
    expect(fromIranian(1405, 7, 31)).toBeNull();
    expect(fromIranian(1405, 13, 1)).toBeNull();
    expect(fromIranian(1405, 1, 0)).toBeNull();
  });

  it('agrees with the calendar that Node knows, day by day from 1395 to 1410', () => {
    const parts = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' });
    for (let at = Date.UTC(2016, 2, 20); at < Date.UTC(2032, 2, 20); at += 86_400_000) {
      const of = Object.fromEntries(parts.formatToParts(at).map((p) => [p.type, p.value]));
      const iso = new Date(at).toISOString().slice(0, 10);
      const [year, month, day] = [Number(of.year), Number(of.month), Number(of.day)];
      expect(fromIranian(year, month, day), iso).toBe(iso);
      expect(toIranian(iso)).toEqual({ year, month, day });
    }
  });
});
