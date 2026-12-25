import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';

/*
 * The frozen databases, of version 6: what 0.9.0 makes of the databases that 0.3.1, 0.4.0 and 0.5.0
 * left. The header of each says how it was made. They are frozen: never made again or edited.
 */

/** The data as 0.3.1 left it. */
export const FROZEN_SQL = path.join(process.cwd(), 'tests', 'fixtures', 'frozen', 'database.sql');
/** The data as 0.4.0 left it. */
export const FROZEN_040_SQL = path.join(process.cwd(), 'tests', 'fixtures', 'frozen', 'database-0.4.0.sql');
/** The data as 0.5.0 left it. */
export const FROZEN_050_SQL = path.join(process.cwd(), 'tests', 'fixtures', 'frozen', 'database-0.5.0.sql');

/** The database as 0.3.1 left it, version 0, for the tests that need one to convert. */
export const FROZEN_VERSION_0_SQL = path.join(process.cwd(), 'tests', 'fixtures', 'frozen', 'database-version-0.sql');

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
