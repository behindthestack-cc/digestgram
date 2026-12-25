import { conversionCombine } from '../conversionCombine.js';
import { conversionComments } from '../conversionComments.js';
import { conversionScopeCheck } from '../conversionScopeCheck.js';
import { conversionTo1 } from '../conversionTo1.js';
import { conversionTo2 } from '../conversionTo2.js';
import { conversionTo3 } from '../conversionTo3.js';
import type { DatabaseSync } from 'node:sqlite';

/**
 * How the stored data gets from one version of the database to the next. The version is SQLite's
 * `user_version`; a database without one is version 0, which covers every release up to 0.3.x.
 *
 * `conversions[n]` turns version `OLDEST_VERSION + n` into the next one, so the version of this app is
 * `OLDEST_VERSION` plus the length of the list. A conversion doesn't open, back up or commit:
 * `convert.ts` does that, and runs every missing one in one transaction, with foreign keys off.
 *
 * A new install runs the whole list on the empty tables of version 0, so it cannot differ in shape
 * from a converted database. An entry that a release has shipped stays as it is; what comes later is
 * a new entry.
 */
export interface Conversion {
  /** Change the shape and move the data. */
  apply(d: DatabaseSync): void;
  /** Runs after `apply`, before anything is committed. Throw to leave the database as it was. */
  check?(d: DatabaseSync): void;
}

/** The version that the first conversion starts from. */
export const OLDEST_VERSION = 0;

export const conversions: Conversion[] = [
  // Version 1: collections, selections and analyses.
  conversionTo1,
  // Version 2: what spec #66 adds.
  conversionTo2,
  // Version 3: what spec #67 adds.
  conversionTo3,
  // What spec #69 adds: the comments.
  conversionComments,
  // What spec #68 adds: the scope check.
  conversionScopeCheck,
  // Version 6: what spec #70 adds, combining and refreshing. Open until its release.
  conversionCombine,
];

export const currentVersion = (): number => OLDEST_VERSION + conversions.length;
