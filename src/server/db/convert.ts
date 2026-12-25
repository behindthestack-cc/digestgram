import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { conversions, currentVersion, OLDEST_VERSION } from './conversions.js';
import { DatabaseRefusal, moveAside } from './refusal.js';
import { inOneTransaction, release } from './transactions.js';

/** Convert a database from version `from`. The caller has sole use of it, and it is given back after the commit. */
export function convert(d: DatabaseSync, file: string, from: number): void {
  checkDiskSpace(file);
  const backup = writeBackup(d, file, from);
  const toGoBack = `stop the app, ${moveAside(file)}, copy the backup to ${file}, then start the older version.`;
  console.log(`Converting the database at ${file} from version ${from} to ${currentVersion()}.`);
  console.log(`  backup     : ${backup}`);
  console.log(`  to go back : ${toGoBack}`);

  try {
    inOneTransaction(d, () => runConversions(d, from));
  } catch (err) {
    const failure = `Converting the database at ${file} failed: ${(err as Error).message}.`;
    throw new DatabaseRefusal(
      removeUnneeded(backup, d)
        ? `${failure} The database was not changed, so no backup is needed and the one made for this conversion was removed again.`
        : `${failure} It is not certain that the database is as it was. The backup made before the conversion is at ${backup}. To go back: ${toGoBack}`,
    );
  }
  release(d);
  console.log(`Converted the database to version ${currentVersion()}.`);
}

/**
 * Remove the backup of a conversion that was rolled back, so that an app that is restarted again
 * and again does not fill the disk with copies. It stays, with `false`, unless the database still
 * reads exactly like it.
 */
function removeUnneeded(backup: string, d: DatabaseSync): boolean {
  try {
    if (!readsLike(d, backup)) return false;
    fs.rmSync(backup);
    return true;
  } catch {
    return false;
  }
}

/** Whether the database has the version, the shape and the rows, in the same order, of its backup. */
function readsLike(d: DatabaseSync, backup: string): boolean {
  const saved = new DatabaseSync(backup, { readOnly: true });
  try {
    const same = (sql: string) => sameRows(d.prepare(sql), saved.prepare(sql));
    if (!same('PRAGMA user_version')) return false;
    if (!same('SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name')) return false;
    const tables = d.prepare(`SELECT name FROM sqlite_schema WHERE type = 'table'`).all() as { name: string }[];
    const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;
    return tables.every(({ name }) => {
      // The stored columns only: a computed one can fail to compute, as the guard for old versions does.
      const columns = d.prepare('SELECT name FROM pragma_table_info(?)').all(name) as { name: string }[];
      // NOT INDEXED: in the order of the table itself, whatever indexes SQLite would choose.
      return same(`SELECT ${columns.map((c) => quoted(c.name)).join(', ')} FROM ${quoted(name)} NOT INDEXED`);
    });
  } finally {
    saved.close();
  }
}

function sameRows(a: StatementSync, b: StatementSync): boolean {
  // Integers beyond what a JavaScript number holds would throw otherwise.
  a.setReadBigInts(true);
  b.setReadBigInts(true);
  const others = b.iterate();
  for (const row of a.iterate()) {
    const other = others.next();
    if (other.done || !isDeepStrictEqual(row, other.value)) return false;
  }
  return others.next().done === true;
}

export function runConversions(d: DatabaseSync, from: number): void {
  for (let version = from; version < currentVersion(); version++) {
    const conversion = conversions[version - OLDEST_VERSION]!;
    conversion.apply(d);
    conversion.check?.(d);
    d.exec(`PRAGMA user_version = ${version + 1}`);
  }
}

/** Room for the backup, for the data growing in the conversion and for the write-ahead log. */
function checkDiskSpace(file: string): void {
  const size = fs.statSync(file).size + (fs.statSync(`${file}-wal`, { throwIfNoEntry: false })?.size ?? 0);
  const needed = 4 * size + 16 * 1024 * 1024;
  const disk = fs.statfsSync(path.dirname(file));
  const free = disk.bavail * disk.bsize;
  if (free >= needed) return;
  const mb = (bytes: number) => Math.ceil(bytes / (1024 * 1024));
  throw new DatabaseRefusal(
    `Not enough free disk space to convert the database at ${file}: the backup, the new data and the working space ` +
      `need about ${mb(needed)} MB, and ${mb(free)} MB are free. Free some space and start again. The database was not changed.`,
  );
}

/**
 * A complete copy of the database next to it, including what is still in its write-ahead log. It is
 * written under a `.partial` name and gets its real name only when it is on disk, so a half-written
 * one never looks like a backup. No existing file is replaced.
 */
function writeBackup(d: DatabaseSync, file: string, version: number): string {
  const { dir, name, ext } = path.parse(file);
  const time = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  let backup = '';
  for (let n = 1; ; n++) {
    backup = path.join(dir, `${name}.v${version}-${time}${n === 1 ? '' : `-${n}`}.backup${ext}`);
    if (!fs.existsSync(backup) && !fs.existsSync(`${backup}.partial`)) break;
  }
  const partial = `${backup}.partial`;
  try {
    createWithModeOf(file, partial);
    // VACUUM INTO accepts an existing empty file and keeps the row ids.
    d.prepare('VACUUM INTO ?').run(partial);
    sync(partial);
    giveName(partial, backup);
    syncDirectory(dir);
  } catch (err) {
    fs.rmSync(partial, { force: true });
    throw new DatabaseRefusal(
      `Could not write the backup of the database at ${file}: ${(err as Error).message}. The database was not changed.`,
    );
  }
  return backup;
}

/** An empty file with the permissions of `original` from the moment it exists: it can hold API keys. */
function createWithModeOf(original: string, file: string): void {
  const mode = fs.statSync(original).mode & 0o777;
  const umask = process.umask(0);
  try {
    fs.closeSync(fs.openSync(file, 'wx', mode));
  } finally {
    process.umask(umask);
  }
}

/** Wait until a file is on disk. Opened for writing, because Windows syncs no other. */
function sync(file: string): void {
  const fd = fs.openSync(file, 'r+');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/** The same for the names in a directory, where the system can do it; Windows and some network drives cannot. */
function syncDirectory(dir: string): void {
  try {
    const fd = fs.openSync(dir, 'r');
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    // The backup itself is on disk already.
  }
}

/** Rename without ever replacing a file. */
function giveName(from: string, to: string): void {
  try {
    fs.linkSync(from, to);
    fs.unlinkSync(from);
  } catch (err) {
    // A file system without hard links: the name was free a moment ago and we hold the database.
    if ((err as NodeJS.ErrnoException).code === 'EEXIST' || fs.existsSync(to)) throw err;
    fs.renameSync(from, to);
  }
}
