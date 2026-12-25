import type { DatabaseSync } from 'node:sqlite';

/**
 * How the stored data gets from one version of the database to the next. The version is SQLite's
 * `user_version`. A database below `OLDEST_VERSION` is refused (`open.ts`); Digestgram 0.9.0
 * converts it.
 *
 * `conversions[n]` turns version `OLDEST_VERSION + n` into the next one, so the version of this app is
 * `OLDEST_VERSION` plus the length of the list. A conversion doesn't open, back up or commit:
 * `convert.ts` does that, and runs every missing one in one transaction, with foreign keys off.
 *
 * To add one:
 * 1. Append it to the list. An entry that a release has shipped is never edited.
 * 2. Change the text in `schema.ts` with it, which new databases are made from. A new column goes where
 *    ALTER TABLE puts it: after the last column, before the constraints of the table.
 * 3. Where a table has to be rebuilt, write the new one out whole. Never edit the stored text of a table:
 *    it differs between databases of one version.
 * 4. Teach the message about a lost version number (`refuseOld` in `open.ts`) to tell the new version
 *    by its tables.
 *
 * "a new database has the shape of the frozen one" in tests/start.database.test.ts fails when the list
 * and the text differ.
 */
export interface Conversion {
  /** Change the shape and move the data. */
  apply(d: DatabaseSync): void;
  /** Runs after `apply`, before anything is committed. Throw to leave the database as it was. */
  check?(d: DatabaseSync): void;
}

/** The version that the first conversion starts from, and the oldest that is opened. */
export const OLDEST_VERSION = 6;

export const conversions: Conversion[] = [];

export const currentVersion = (): number => OLDEST_VERSION + conversions.length;
