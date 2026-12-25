import { describe, expect, it } from 'vitest';
import { numbersOf } from '../src/shared/numbersOf.js';

const of = (text: string) => [...numbersOf(text)];

/** The numbers a text names, each in one form (#164). */

describe('the numbers of a text', () => {
  it('are the same in the digits of every script', () => {
    for (const twelve of ['12', '۱۲', '١٢', '१२', '１２', '𝟏𝟐']) expect(of(`They were ${twelve} people`), twelve).toEqual(['12']);
  });

  it('are the same with any sign between thousands, or none', () => {
    for (const n of ['12000', '12,000', '12.000', '12 000', '12\u00a0000', '12\u202f000', '12’000', '۱۲٬۰۰۰', '۱۲،۰۰۰']) expect(of(`${n} people`), n).toEqual(['12000']);
    for (const n of ['1234567', '1,234,567', '1 234 567', '1.234.567']) expect(of(n), n).toEqual(['1234567']);
  });

  it('are the same with any decimal sign', () => {
    for (const n of ['2.5', '2,5', '۲٫۵', '۲/۵', '2.50']) expect(of(`${n} %`), n).toEqual(['2.5']);
    for (const n of ['1,234.5', '1.234,5', '1 234,5', '1234.5']) expect(of(n), n).toEqual(['1234.5']);
    expect(of('0.125 and 0,25')).toEqual(['0.125', '0.25']);
  });

  it('stay apart where they are apart', () => {
    expect(of('In 2024 300 people came, 12 of them early; 7.')).toEqual(['2024', '300', '12', '7']);
    expect(of('On 12.05.2024 at 10:30, rows 3-4')).toEqual(['12', '5', '2024', '10', '30', '3', '4']);
    expect(of('2.5 is not 25, 12 is not 120')).toEqual(['2.5', '25', '12', '120']);
    expect(of('No number at all')).toEqual([]);
  });
});
