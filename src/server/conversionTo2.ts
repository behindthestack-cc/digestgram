import type { DatabaseSync } from 'node:sqlite';
import type { Conversion } from './conversions.js';

/**
 * The conversion to version 2, the database of release 0.5.0 (spec #66).
 *
 * **Open until 0.5.0 is released, frozen afterwards.** Until then a later ticket of the spec adds its
 * columns to `ADDED_COLUMNS` (the kind of a job and the name of a selection, #85; the name of a
 * collection, #90) and nothing makes a version 3 for them. After the release the list is what 0.5.0
 * shipped, and what comes later is a new conversion.
 *
 * It only adds columns, so no row of the old database is rewritten. A new column is empty on the old
 * rows, which the app reads as "unknown", and the check insists on it: a ticket whose column gets a
 * value here has to say so in the check.
 */
const ADDED_COLUMNS: { table: string; column: string; definition: string }[] = [
  // How many comments a post has: a number, 'none' for a channel without comments, NULL for unknown.
  // NULL beside known reactions: read by 0.5.0 or newer, and Telegram gave no number.
  { table: 'collection_posts', column: 'comments', definition: `INTEGER CHECK (comments = 'none' OR typeof(comments) = 'integer' AND comments >= 0)` },
  // The reactions of a post as JSON, '[]' when there are none, NULL for unknown.
  { table: 'collection_posts', column: 'reactions_json', definition: 'TEXT' },
];

const tables = [...new Set(ADDED_COLUMNS.map((c) => c.table))];
const rowsOf = (d: DatabaseSync, table: string) => d.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n as number;
const rowsBefore = new WeakMap<DatabaseSync, Map<string, number>>();

export const conversionTo2: Conversion = {
  apply(d) {
    rowsBefore.set(d, new Map(tables.map((table) => [table, rowsOf(d, table)])));
    for (const { table, column, definition } of ADDED_COLUMNS) d.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  },

  check(d) {
    const differing = [
      ...tables.filter((table) => rowsOf(d, table) !== rowsBefore.get(d)!.get(table)).map((table) => `the rows of ${table} changed in number`),
      // Nothing is known about the old rows, so nothing may be said about them.
      ...ADDED_COLUMNS.filter(({ table, column }) => d.prepare(`SELECT 1 FROM ${table} WHERE ${column} IS NOT NULL LIMIT 1`).get()).map(
        ({ table, column }) => `${table}.${column} holds a value`,
      ),
    ];
    if (differing.length > 0) throw new Error(`the converted data is not the data that was there (${differing.join('; ')})`);
  },
};
