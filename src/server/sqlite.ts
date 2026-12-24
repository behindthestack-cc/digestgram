import type { DatabaseSync } from 'node:sqlite';
import { absolutePath, getConfig } from './config.js';
import { openCurrentReadOnly, openUpToDate } from './upgrade.js';
import type { Id } from '../shared/types.js';

let db: DatabaseSync | null = null;

/** The configured database, brought up to this app's version. Throws `DatabaseRefusal`. */
export function getDb(): DatabaseSync {
  db ??= openUpToDate(absolutePath(getConfig().storage.dbPath));
  return db;
}

/**
 * Open this database file read-only and make it the one `getDb` returns, with nothing that writes.
 * For diagnostic scripts that read a stored run (the writer A/B script). Refuses a database that
 * is not at this app's version with `DatabaseRefusal`.
 */
export function openReadOnlyDb(file: string): DatabaseSync {
  db?.close();
  db = null;
  db = openCurrentReadOnly(file);
  return db;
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
