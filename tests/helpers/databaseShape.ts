import type { DatabaseSync } from 'node:sqlite';

/**
 * A string, a quoted name, a comment, blanks, a word, a comparison such as >= or <>, or one other
 * character. Strings come first, so that a -- inside one is not taken for a comment.
 */
const TOKENS = /'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|\/\*[^]*?\*\/|\s+|\w+|[<>=!|]+|./g;

/** The words of a CREATE text, without comments, blanks and quotes around plain names. */
const words = (sql: string) =>
  (sql.match(TOKENS) ?? [])
    .filter((token) => !/^(--|\/\*|\s)/.test(token))
    .map((token) => (/^"[A-Za-z_]\w*"$/.test(token) ? token.slice(1, -1) : token))
    .join(' ');

/**
 * The shape of a database, to compare two of them: every object of the schema with its CREATE text,
 * and the indexes of each table in their order, the automatic ones included. Of two indexes that fit
 * equally SQLite takes the one made last, so the order is part of the shape.
 * The CREATE text, because `table_xinfo` and the like don't show CHECKs.
 */
export function databaseShape(d: DatabaseSync): string[] {
  const objects = d.prepare('SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name').all();
  const indexes = d.prepare('SELECT name FROM pragma_index_list(?) ORDER BY seq');
  return [
    // An automatic index has no text.
    ...objects.map((o) => `${o.type} ${o.name} on ${o.tbl_name}: ${o.sql === null ? '' : words(o.sql as string)}`),
    ...objects
      .filter((o) => o.type === 'table')
      .map((o) => `indexes of ${o.name}: ${indexes.all(o.name as string).map((i) => i.name).join(' ')}`),
  ];
}
