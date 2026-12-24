// What is wrong with the columns of a question: one check for the server and the form, in the same
// words, with no library so that the pages' script stays small.

import {
  MAX_COLUMNS,
  MAX_COLUMN_DESCRIPTION,
  MAX_COLUMN_NAME,
  MAX_COLUMN_VALUES,
  MAX_VALUE_LENGTH,
  UNCLEAR,
  type Column,
} from './questions.js';

/** A text with something a reader can see in it, not only spaces and invisible characters. */
export const SOMETHING_TO_SEE = /[^\p{C}\p{Z}]/u;
/** Names and values that look the same on a page are the same: capitals and the number of spaces don't count. */
export const fold = (s: string): string => s.trim().replace(/\s+/g, ' ').toLowerCase();

/** The values of a fixed list as they count: visible ones, each once, without `unclear`. */
export const namedValues = (values: string[]): string[] =>
  values
    .map((v) => v.trim())
    .filter((v, i, all) => SOMETHING_TO_SEE.test(v) && all.findIndex((o) => fold(o) === fold(v)) === i && fold(v) !== UNCLEAR);

function problemOf(column: Column): string | null {
  const name = column.name.trim();
  if (name.length > MAX_COLUMN_NAME) return `A column’s name has at most ${MAX_COLUMN_NAME} characters.`;
  if (!SOMETHING_TO_SEE.test(name)) return 'A column’s name is empty.';
  if (column.description.trim().length > MAX_COLUMN_DESCRIPTION) return `A description has at most ${MAX_COLUMN_DESCRIPTION} characters.`;
  if (column.type !== 'list') return null;
  if (column.values.some((v) => v.trim().length > MAX_VALUE_LENGTH)) return `A value has at most ${MAX_VALUE_LENGTH} characters.`;
  const values = namedValues(column.values);
  if (values.length === 0) return `The list of “${name}” needs at least one value.`;
  if (values.length > MAX_COLUMN_VALUES) return `A list has at most ${MAX_COLUMN_VALUES} values.`;
  return null;
}

/** For each column what is wrong with it, or null. A name used twice is said at its second column. */
export function columnProblems(columns: Column[]): (string | null)[] {
  const seen = new Set<string>();
  return columns.map((column, i) => {
    const name = fold(column.name);
    const twice = seen.has(name);
    seen.add(name);
    if (i >= MAX_COLUMNS) return `At most ${MAX_COLUMNS} columns.`;
    return problemOf(column) ?? (twice ? 'Two columns have the same name.' : null);
  });
}
