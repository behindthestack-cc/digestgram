import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { openUpToDate } from '../../src/server/upgrade.js';

/** The database as 0.3.1 left it, version 0. */
export const FROZEN_SQL = path.join(process.cwd(), 'tests', 'fixtures', 'frozen', 'database.sql');
/** The database as 0.4.0 left it, version 1; see scripts/make-frozen-db-0.4.0.ts. */
export const FROZEN_040_SQL = path.join(process.cwd(), 'tests', 'fixtures', 'frozen', 'database-0.4.0.sql');

/** The database as 0.5.0 left it, version 2; see scripts/make-frozen-db-0.5.0.ts. */
export const FROZEN_050_SQL = path.join(process.cwd(), 'tests', 'fixtures', 'frozen', 'database-0.5.0.sql');

/** The database as 0.6.0 left it, version 3; see scripts/make-frozen-db-0.6.0.ts. */
export const FROZEN_060_SQL = path.join(process.cwd(), 'tests', 'fixtures', 'frozen', 'database-0.6.0.sql');

/** The database as 0.7.0 left it, version 4, with comments; see scripts/make-frozen-db-0.7.0.ts. */
export const FROZEN_070_SQL = path.join(process.cwd(), 'tests', 'fixtures', 'frozen', 'database-0.7.0.sql');

/** The database as 0.8.0 left it, version 5, with scope checks; see scripts/make-frozen-db-0.8.0.ts. */
export const FROZEN_080_SQL = path.join(process.cwd(), 'tests', 'fixtures', 'frozen', 'database-0.8.0.sql');

/**
 * Builds the frozen database in `dir`. The writer stays open until `close` is called, so that
 * rows are still in the -wal file, as they are beside a server that is running.
 */
export function buildFrozenDb(dir: string, sqlFile = FROZEN_SQL): { file: string; close(): void } {
  const file = path.join(dir, 'frozen.sqlite');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA wal_autocheckpoint = 0');
  db.exec(fs.readFileSync(sqlFile, 'utf8'));
  return { file, close: () => db.close() };
}

/** The frozen database, changed by `sql` and then converted, as `<name>.sqlite` in `dir`. The caller closes it. */
export function convertFrozenDb(dir: string, name: string, sql = ''): DatabaseSync {
  const file = path.join(dir, `${name}.sqlite`);
  const old = new DatabaseSync(file);
  old.exec(fs.readFileSync(FROZEN_SQL, 'utf8'));
  old.exec(sql);
  old.close();
  return openUpToDate(file);
}

export const checksum = (file: string): string => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/** The checksum of a database file and of its -wal file. */
export function checksums(file: string): (string | null)[] {
  return [file, `${file}-wal`].map((f) => (fs.existsSync(f) ? checksum(f) : null));
}

/** Every file under `dir`, by its path relative to it. */
export function readTree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    out[path.relative(dir, file)] = fs.readFileSync(file, 'utf8');
  }
  return out;
}
