import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { openUpToDate } from '../../src/server/upgrade.js';

export const FROZEN_SQL = path.join(process.cwd(), 'tests', 'fixtures', 'frozen', 'database.sql');

/**
 * Builds the frozen database in `dir`. The writer stays open until `close` is called, so that
 * rows are still in the -wal file, as they are beside a server that is running.
 */
export function buildFrozenDb(dir: string): { file: string; close(): void } {
  const file = path.join(dir, 'frozen.sqlite');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA wal_autocheckpoint = 0');
  db.exec(fs.readFileSync(FROZEN_SQL, 'utf8'));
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
