import { describe, expect, it } from 'vitest';
import { csv, CSV_RULE, neutralised } from '../src/server/export/csv.js';
import { parseCsv, unmarked } from './helpers/parseCsv.js';

/** The CSV of an export: what a spreadsheet reads back, and no formula from a post or a model (#115). */

const RTL = 'دیوار "باید" ساخته شود،\nاین\u200cجا';
const rows = [
  ['number', 'quote', 'translation'],
  ['1', RTL, 'a, b; "c"\r\nd'],
  ['2', '  leading and trailing  ', ''],
];

describe('csv', () => {
  it('has the mark for Excel and CRLF, and a parser reads every cell back', () => {
    const text = csv(rows);
    expect(text.startsWith('\ufeff')).toBe(true);
    expect(text.endsWith('\r\n')).toBe(true);
    expect(parseCsv(text)).toEqual(rows);
  });
});

describe('a cell that a spreadsheet would take for a formula', () => {
  const formulas = [
    '=1+1', '+1+1', '-cmd|x', '@SUM(A1)', '\t=1', '\r=1', '\n=1', '  =1', '\u200b=1', '\u00a0+1',
    '\uff1d1+1', '\uff0b1', '\uff0dx', '\uff20x', '- a list item', '\tplain text', '-5 degrees', "'=quoted",
  ];
  it.each(formulas)('gets a mark that keeps %j from starting one', (cell) => {
    expect(neutralised(cell).startsWith("'")).toBe(true);
    expect(unmarked(neutralised(cell))).toBe(cell);
  });

  it.each(['', 'word', 'a=b', "'quoted'", 'x\n=1', '-5', '-1.5', '-0', '12'])('leaves %j as it is', (cell) => {
    expect(neutralised(cell)).toBe(cell);
    expect(unmarked(cell)).toBe(cell);
  });
});

/** Excel with a semicolon as separator splits inside a text, so a sign after one would start a cell of its own (#138). */
describe('a formula sign after a semicolon or a tab inside a text', () => {
  const inside = [
    'a post;=1+1', 'a post; ​+1', 'a\t-cmd', 'x;＝1', 'x;＋1', 'x;－1', 'x;＠x', '=a;=b;@c', "it's;'=x", 'price; -5', 'x;\t\t=1', ';=1', 'x;\n=1',
  ];
  const startsAFormula = /^[\p{Z}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]*[=+\-@＝＋－＠]/u;

  it.each(inside)('gets a mark that keeps %j from making one, and comes off again', (cell) => {
    const marked = neutralised(cell);
    expect(marked.split(/[;\t]/).slice(1).filter((part) => startsAFormula.test(part))).toEqual([]);
    expect(unmarked(marked)).toBe(cell);
  });

  it('puts it before the sign', () => {
    expect(neutralised('a post;=1+1')).toBe("a post;'=1+1");
    expect(neutralised('a; =1')).toBe("a; '=1");
  });

  /** A stranger's comment is exported too, and one of nothing but tabs mustn't hold up the server. */
  it('takes no longer than its length for a text full of tabs', () => {
    const before = process.cpuUsage();
    expect(neutralised('x' + '\t'.repeat(50_000) + 'x')).toHaveLength(50_002);
    const { user } = process.cpuUsage(before);
    expect(user / 1000).toBeLessThan(500);
  });

  it.each(["a;b", "semi; 'quoted'", "1;2", "a - b; c"])('leaves %j as it is', (cell) => {
    expect(neutralised(cell)).toBe(cell);
    expect(unmarked(cell)).toBe(cell);
  });

  it('is said in the method note’s sentence about the apostrophe', () => {
    expect(CSV_RULE).toContain('after a semicolon or a tab');
  });
});
