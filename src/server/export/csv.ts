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

export const neutralised = (cell: string): string => (STARTS_A_FORMULA.test(cell) && !NEGATIVE_NUMBER.test(cell) ? `'${cell}` : cell);

/** The value behind a cell: what `neutralised` put in front comes off again. */
export const restored = (cell: string): string =>
  cell.startsWith("'") && neutralised(cell.slice(1)) !== cell.slice(1) ? cell.slice(1) : cell;

/** The rules, as the method note says them. */
export const CSV_RULE =
  'Commas separate the cells: where a spreadsheet shows a whole row in one cell, import the file with the comma as separator. A cell that begins with = + - @, a tab or a line break (also after spaces or invisible characters, and in full width) has an apostrophe in front, so that no spreadsheet reads it as a formula. To get the value, take off that one apostrophe. A plain negative number has none.';

const field = (cell: string): string => {
  const value = neutralised(cell);
  return /[",\r\n]/.test(value) || value !== value.trim() ? `"${value.replaceAll('"', '""')}"` : value;
};

export const csv = (rows: string[][]): string => `\ufeff${rows.map((row) => `${row.map(field).join(',')}\r\n`).join('')}`;
