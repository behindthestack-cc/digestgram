import type { DatabaseSync } from 'node:sqlite';
import { absolutePath, getConfig } from './config.js';
import { DatabaseRefusal, openCurrentReadOnly, openUpToDate } from './upgrade.js';
import type { Id } from '../shared/types.js';

let db: DatabaseSync | null = null;

const configuredFile = (): string => absolutePath(getConfig().storage.dbPath);

/** The configured database, brought up to this app's version. Throws `DatabaseRefusal`. */
export function getDb(): DatabaseSync {
  db ??= openUpToDate(configuredFile());
  return db;
}

/**
 * Open this database file read-only and make it the one `getDb` returns, with nothing that writes.
 * Refuses a database that is not at this app's version with `DatabaseRefusal`.
 */
export function openReadOnlyDb(file: string): DatabaseSync {
  db?.close();
  db = null;
  db = openCurrentReadOnly(file);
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
