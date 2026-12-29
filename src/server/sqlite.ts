import type { DatabaseSync } from 'node:sqlite';
import { absolutePath, getConfig } from './config.js';
import { openCurrentReadOnly, openUpToDate } from './db/open.js';
import { DatabaseRefusal } from './db/refusal.js';
import type { Id } from '../shared/types.js';

let db: DatabaseSync | null = null;
let closedForGood = false;
let readOnly = false;

/** True once a script has opened the database read-only: nothing can be stored in it. */
export const openedReadOnly = (): boolean => readOnly;

const configuredFile = (): string => absolutePath(getConfig().storage.dbPath);

/** The configured database, brought up to this app's version. Throws `DatabaseRefusal`. */
export function getDb(): DatabaseSync {
  if (closedForGood) throw new Error('The database is closed: the server is stopping.');
  db ??= openUpToDate(configuredFile());
  return db;
}

/**
 * Close the database for the stop of the server; `getDb` doesn't open it again. The last connection
 * to close moves the write-ahead log into the file. Synchronous, so that a caller can exit with
 * nothing running in between.
 */
export function closeDbForGood(): void {
  closedForGood = true;
  db?.close();
  db = null;
}

/**
 * Open this database file read-only and make it the one `getDb` returns, with nothing that writes.
 * Refuses a database that is not at this app's version with `DatabaseRefusal`.
 */
export function openReadOnlyDb(file: string): DatabaseSync {
  db?.close();
  db = null;
  db = openCurrentReadOnly(file);
  readOnly = true;
  return db;
}

/**
 * `openReadOnlyDb` for the command line scripts, on the configured database unless they name one.
 * A refusal is printed without a stack trace and ends the script with exit code 1.
 */
export function openDbForScript(file = configuredFile()): void {
  try {
    openReadOnlyDb(file);
  } catch (err) {
    if (!(err instanceof DatabaseRefusal)) throw err;
    console.error(err.message);
    process.exit(1);
  }
}

export type Row = Record<string, unknown>;

/** What JavaScript's `trim` takes off, for SQL that has to call the same texts empty: SQLite's own takes off spaces only. */
export const BLANKS = '\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff';

export function json<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string' || value === '') return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function newId(prefix: string): Id {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}${rand}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}
