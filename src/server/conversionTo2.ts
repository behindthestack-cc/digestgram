import type { DatabaseSync } from 'node:sqlite';
import type { Conversion } from './conversions.js';
import { convertedResults } from './convertedResults.js';

/**
 * The conversion to version 2, the database of release 0.5.0 (spec #66).
 *
 * **Open until 0.5.0 is released, frozen afterwards.** Until then a later ticket of the spec adds its
 * columns to `ADDED_COLUMNS` (the kind of a job and the name of a selection, #85; the name of a
 * collection, and what deleting and renaming need, #90; the walk topic of a project, #92) and nothing
 * makes a version 3 for them. After the release the list is what 0.5.0 shipped, and what comes later
 * is a new conversion.
 *
 * It only adds columns, so no old value of a row is rewritten. A new column is empty on the old
 * rows, which the app reads as "unknown", and the check insists on it. A column whose old rows do
 * have a value names it in `filledWith`, and the check insists on that value instead. One that is
 * worked out for each row says `workedOut`; convertedResults.ts fills and checks it.
 */
const ADDED_COLUMNS: { table: string; column: string; definition: string; filledWith?: string; workedOut?: true }[] = [
  // How many comments a post has: a number, 'none' for a channel without comments, NULL for unknown.
  // NULL beside known reactions: read by 0.5.0 or newer, and Telegram gave no number.
  { table: 'collection_posts', column: 'comments', definition: `INTEGER CHECK (comments = 'none' OR typeof(comments) = 'integer' AND comments >= 0)` },
  // The reactions of a post as JSON, '[]' when there are none, NULL for unknown.
  { table: 'collection_posts', column: 'reactions_json', definition: 'TEXT' },
  // What a run did (#85). Every run from before version 2 walked; #89 adds 'digest'.
  { table: 'runs', column: 'kind', definition: `TEXT NOT NULL DEFAULT 'walk' CHECK (kind IN ('walk', 'selection', 'digest'))`, filledWith: 'walk' },
  // The name of a selection, NULL for one that was never given one, as every old one.
  { table: 'selections', column: 'name', definition: 'TEXT' },
  // Deleting and renaming (#90). A collection's own name, NULL while it has only the made one.
  { table: 'collections', column: 'name', definition: 'TEXT' },
  // The name the app made for a selection, which an emptied name brings back; NULL where the app made none.
  { table: 'selections', column: 'made_name', definition: 'TEXT' },
  // The selection a job makes a new one from, so that it can't be deleted while the job runs. No
  // reference: the run stays when the selection goes.
  { table: 'runs', column: 'from_selection_id', definition: 'TEXT' },
  // When the reading of a collection ended (#89): a value with its origin, as in a snapshot; NULL for unknown.
  { table: 'collections', column: 'read_ended', definition: 'TEXT', workedOut: true },
  // What shaped a digest (#89), written once with its analysis.
  { table: 'analyses', column: 'snapshot', definition: 'TEXT', workedOut: true },
  // The walk topic of a project as JSON (#92), NULL for none, as every old project.
  { table: 'projects', column: 'walk_topic_json', definition: 'TEXT' },
];

const tables = [...new Set(ADDED_COLUMNS.map((c) => c.table))];
const rowsOf = (d: DatabaseSync, table: string) => d.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n as number;
const rowsBefore = new WeakMap<DatabaseSync, Map<string, number>>();

export const conversionTo2: Conversion = {
  apply(d) {
    rowsBefore.set(d, new Map(tables.map((table) => [table, rowsOf(d, table)])));
    for (const { table, column, definition } of ADDED_COLUMNS) d.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    convertedResults.apply(d);
  },

  check(d) {
    const differing = [
      ...tables.filter((table) => rowsOf(d, table) !== rowsBefore.get(d)!.get(table)).map((table) => `the rows of ${table} changed in number`),
      // Nothing else is known about the old rows, so nothing may be said about them.
      ...ADDED_COLUMNS.filter(({ workedOut }) => !workedOut).filter(({ table, column, filledWith }) =>
        d
          .prepare(`SELECT 1 FROM ${table} WHERE ${column} IS NOT ${filledWith ? `'${filledWith}'` : 'NULL'} LIMIT 1`)
          .get(),
      ).map(({ table, column }) => `${table}.${column} holds a value`),
      ...convertedResults.compare(d),
    ];
    if (differing.length > 0) throw new Error(`the converted data is not the data that was there (${differing.join('; ')})`);
  },
};
