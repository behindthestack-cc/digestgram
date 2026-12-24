/** A strict reader of RFC 4180 CSV, apart from the app's writer: it knows the mark, quotes and CRLF. */
export function parseCsv(text: string): string[][] {
  const body = text.startsWith('﻿') ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (body[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"') {
      if (cell !== '') throw new Error(`A quotation mark inside an unquoted cell at ${i}.`);
      quoted = true;
    } else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\r' && body[i + 1] === '\n') {
      rows.push([...row, cell]);
      row = [];
      cell = '';
      i++;
    } else if (c === '\r' || c === '\n') throw new Error(`A bare line break outside quotes at ${i}.`);
    else cell += c;
  }
  if (quoted || cell !== '' || row.length > 0) throw new Error('The file ends inside a row.');
  return rows;
}

/** A cell starts with a formula, apostrophes aside, after spaces or invisible characters. */
const FORMULA = "(?:(?![\\t\\r\\n])[\\p{Z}\\p{Cc}\\p{Cf}\\p{Default_Ignorable_Code_Point}])*[=+\\-@\\uff1d\\uff0b\\uff0d\\uff20\\t\\r\\n]";
const LEADING = new RegExp(`^'(?='*${FORMULA})`, 'u');
const INSIDE = /([;\t][\p{Z}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]*'*)'(?=[=+\-@＝＋－＠])/gu;

/** The value behind a cell: the apostrophes the app put in come off again. */
export const unmarked = (cell: string): string => cell.replace(LEADING, '').replace(INSIDE, '$1');
