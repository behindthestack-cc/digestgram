// The CSV of an export: RFC 4180 with CRLF and the byte order mark that lets Excel read it as UTF-8.
// A spreadsheet takes a cell that starts with = + - @ or with a tab or line break for a formula, and
// cells hold the words of posts and models, so such a cell gets an apostrophe in front.

/**
 * What a spreadsheet would read as the start of a formula: the signs, also full-width, or a tab, CR
 * or LF, after any spaces and invisible characters. A cell that already starts with apostrophes
 * before them is marked too, so that taking the mark off is never ambiguous.
 */
const STARTS_A_FORMULA = /^'*(?:(?![\t\r\n])[\p{Z}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}])*[=+\-@\uff1d\uff0b\uff0d\uff20\t\r\n]/u;
/** A negative number says nothing to a spreadsheet but itself. */
const NEGATIVE_NUMBER = /^-\d+(\.\d+)?$/;
/**
 * The place in front of a formula sign that follows a semicolon or a tab inside a text: a spreadsheet
 * that takes one of them as its separator would start a cell there (#138). Apostrophes already in
 * front of the sign stay and get one more, so that taking it off is never ambiguous. It matches
 * without a sign too and so takes every space once: else a comment of tabs alone would take minutes.
 */
const INSIDE_A_TEXT = /([;\t][\p{Z}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]*'*)([=+\-@\uff1d\uff0b\uff0d\uff20]?)/gu;

export const neutralised = (cell: string): string => {
  const inside = cell.replace(INSIDE_A_TEXT, (all, before: string, sign: string) => (sign ? `${before}'${sign}` : all));
  return STARTS_A_FORMULA.test(cell) && !NEGATIVE_NUMBER.test(cell) ? `'${inside}` : inside;
};

/** The rules, as the method note says them. */
export const CSV_RULE =
  'Commas separate the cells: where a spreadsheet shows a whole row in one cell, import the file with the comma as separator. A cell that begins with = + - @, a tab or a line break (also after spaces or invisible characters, and in full width) has an apostrophe in front, so that no spreadsheet reads it as a formula. These texts were changed too: one stands before each such sign after a semicolon or a tab inside a text, also after spaces, because a spreadsheet that splits there would start a cell with it. To get a value, take off these apostrophes. A plain negative number has none.';

const field = (cell: string): string => {
  const value = neutralised(cell);
  return /[",\r\n]/.test(value) || value !== value.trim() ? `"${value.replaceAll('"', '""')}"` : value;
};

/** A moment as a cell has it, in UTC. */
export const isoDate = (unix: number): string => new Date(unix * 1000).toISOString().replace('.000Z', 'Z');

export const csv = (rows: string[][]): string => `\ufeff${rows.map((row) => `${row.map(field).join(',')}\r\n`).join('')}`;
