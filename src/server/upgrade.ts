import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { conversionComments } from './conversionComments.js';
import { conversionScopeCheck } from './conversionScopeCheck.js';
import { conversionCombine } from './conversionCombine.js';
import { conversions, VERSION_0_SCHEMA } from './conversions.js';

/**
 * The database cannot be used as it is. The message says why and what to do, and is all a user
 * needs to see: no stack trace.
 */
export class DatabaseRefusal extends Error {
  override name = 'DatabaseRefusal';
}

const currentVersion = (): number => conversions.length;

/** How long to wait for another program to let go of the database before refusing. */
const BUSY_MS = 2000;

/**
 * Bring the database file up to this app's version and return a connection to it.
 *
 * Whatever goes wrong before the commit, the bytes of the database file stay as they were, and
 * changes still in its write-ahead log stay there.
 */
export function openUpToDate(configuredFile: string): DatabaseSync {
  let file = configuredFile;
  let d: DatabaseSync | undefined;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    d = new DatabaseSync(file);
    // SQLite keeps the write-ahead log next to the real file, so the backup and the way back go there too.
    if (fs.lstatSync(file).isSymbolicLink()) file = fs.realpathSync(file);
    d.exec(`PRAGMA busy_timeout = ${BUSY_MS}`);
    const version = versionOf(d);
    refuseNewer(file, version);
    if (isEmpty(d)) create(d);
    else if (version < currentVersion()) convert(d, file);
    d.exec('PRAGMA busy_timeout = 5000');
    d.exec('PRAGMA journal_mode = WAL');
    d.exec('PRAGMA foreign_keys = ON');
    // What is deleted is overwritten, so that the text of a deleted comment doesn't stay in the file.
    d.exec('PRAGMA secure_delete = ON');
    return d;
  } catch (err) {
    if (d) closeUntouched(d, file);
    throw refusalFor(file, err);
  }
}

/** A read-only connection to a database that is already at this app's version. Never converts. */
export function openCurrentReadOnly(file: string): DatabaseSync {
  let d: DatabaseSync | undefined;
  try {
    d = new DatabaseSync(file, { readOnly: true });
    d.exec('PRAGMA busy_timeout = 5000');
    const version = versionOf(d);
    refuseNewer(file, version);
    if (version < currentVersion()) {
      refuseLostVersion(file, d);
      throw new DatabaseRefusal(
        `The database at ${file} has not been converted yet (version ${version}, this Digestgram needs ${currentVersion()}). ` +
          'Start Digestgram once to convert it, then run this again.',
      );
    }
    return d;
  } catch (err) {
    d?.close();
    throw refusalFor(file, err);
  }
}

function versionOf(d: DatabaseSync): number {
  return (d.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
}

function isEmpty(d: DatabaseSync): boolean {
  return d.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get() === undefined;
}

/**
 * The first step of every way back. A backup that is only copied over the database would read like
 * the database it replaced, because SQLite takes the old -wal file for its own. Moved together, the
 * files stay a database that can be put back.
 */
const moveAside = (file: string): string =>
  `move ${file} into another folder, together with ${file}-wal and ${file}-shm if they are there`;

function refuseNewer(file: string, version: number): void {
  if (version <= currentVersion()) return;
  throw new DatabaseRefusal(
    `The database at ${file} has version ${version}, newer than this Digestgram understands (version ${currentVersion()}). ` +
      `Start the newer Digestgram that wrote it. Or, to go back to a backup, ${moveAside(file)}, and copy the backup to ${file}. ` +
      'The database was not changed.',
  );
}

/**
 * A converted database without its version must not be converted again. The `.dump` command of
 * sqlite3 leaves the version out, and restoring its output gives such a database. Asked in one
 * statement, so that a conversion by another start cannot come in between.
 */
function refuseLostVersion(file: string, d: DatabaseSync): void {
  const lost = d
    .prepare(`SELECT 1 FROM sqlite_schema WHERE name = 'collections' AND (SELECT user_version FROM pragma_user_version) = 0`)
    .get();
  if (!lost) return;
  throw new DatabaseRefusal(
    `The database at ${file} has the tables of Digestgram 0.4.0 or newer but no version number, as after restoring it from ` +
      'the output of .dump in sqlite3. Copy the original with .backup instead. If the original is gone, open this one in an ' +
      `SQLite tool and run "PRAGMA user_version = ${versionOfShape(d)}". The database was not changed.`,
  );
}

/** The version that the tables of a database have, for one that lost its number. */
function versionOfShape(d: DatabaseSync): number {
  if (d.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'collection_parts'").get()) return conversions.indexOf(conversionCombine) + 1;
  if (d.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'scope_checks'").get()) return conversions.indexOf(conversionScopeCheck) + 1;
  // The comments came with their sets, version 3 added the findings, version 2 the number of comments of a post.
  if (d.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'comment_sets'").get()) return conversions.indexOf(conversionComments) + 1;
  if (d.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'findings'").get()) return 3;
  return d.prepare("SELECT 1 FROM pragma_table_info('collection_posts') WHERE name = 'comments'").get() ? 2 : 1;
}

/** The low byte of an SQLite result code is its kind: 5 busy, 6 locked, 26 not a database. */
function kindOf(errcode: number | undefined): number {
  return errcode === undefined ? 0 : errcode & 0xff;
}

/** Whether SQLite gave up because another connection has the database. */
function isHeld(errcode: number | undefined): boolean {
  return kindOf(errcode) === 5 || kindOf(errcode) === 6;
}

function refusalFor(file: string, err: unknown): DatabaseRefusal {
  if (err instanceof DatabaseRefusal) return err;
  const { errcode, message } = err as { errcode?: number; message: string };
  if (isHeld(errcode)) {
    return new DatabaseRefusal(
      `Another program has the database at ${file} open. Stop it (another Digestgram, a database viewer) and start again. ` +
        'The database was not changed.',
    );
  }
  if (kindOf(errcode) === 26) {
    return new DatabaseRefusal(`${file} is not a SQLite database. Check storage.dbPath in the config file. The file was not changed.`);
  }
  return new DatabaseRefusal(`Could not open the database at ${file}: ${message}`);
}

/** The current shape for a new install, with nothing to back up. */
function create(d: DatabaseSync): void {
  inOneTransaction(d, () => {
    // Another start may have created it while this one waited for the lock.
    if (isEmpty(d)) runConversions(d, 0);
  });
}

function inOneTransaction(d: DatabaseSync, work: () => void): void {
  // Has no effect inside a transaction, so it is set here. Rebuilding tables needs it off.
  d.exec('PRAGMA foreign_keys = OFF');
  d.exec('BEGIN EXCLUSIVE');
  commitOrRollBack(d, work);
}

/** Do `work` in the transaction that has begun and commit it; if it throws, nothing of it stays. */
export function commitOrRollBack<T>(d: DatabaseSync, work: () => T): T {
  try {
    const result = work();
    d.exec('COMMIT');
    return result;
  } catch (err) {
    // After some errors, such as a full disk, SQLite has already rolled back.
    if (d.isTransaction) d.exec('ROLLBACK');
    throw err;
  }
}

function runConversions(d: DatabaseSync, from: number): void {
  // For a new install, and because releases from before versions may lack a table.
  if (from === 0) d.exec(VERSION_0_SCHEMA);
  for (let version = from; version < currentVersion(); version++) {
    const conversion = conversions[version]!;
    conversion.apply(d);
    conversion.check?.(d);
    d.exec(`PRAGMA user_version = ${version + 1}`);
  }
}

function convert(d: DatabaseSync, file: string): void {
  // Exclusive use, kept until the commit is done: in this locking mode SQLite does not give the
  // lock back between transactions, so nobody can write between the backup and the conversion. It
  // is asked for after a first read, because only then can it be given back without a checkpoint.
  // This cannot find every other program: a connection in rollback mode holds no lock while it is
  // idle, nor does one that has not read yet. Neither can write until the lock is given back.
  d.exec('PRAGMA locking_mode = EXCLUSIVE');
  d.exec('BEGIN EXCLUSIVE');
  d.exec('ROLLBACK');

  const from = versionOf(d);
  refuseNewer(file, from);
  if (from === currentVersion()) return release(d);
  refuseLostVersion(file, d);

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

/** Give up exclusive use. SQLite drops the lock at the next access after the mode change. */
function release(d: DatabaseSync): void {
  d.exec('PRAGMA locking_mode = NORMAL');
  isEmpty(d);
}

/**
 * Run `work`, in one transaction, if no other program has the database open, and say whether it
 * ran. Exclusive use is asked for as for a conversion and given back at once. `d` is a connection
 * from `openUpToDate`.
 */
export function withSoleUse(d: DatabaseSync, work: () => void): boolean {
  d.exec(`PRAGMA busy_timeout = ${BUSY_MS}`);
  // A connection whose first use of the write-ahead log is an exclusive one can't give it back
  // before it is closed. So it reads once before.
  isEmpty(d);
  try {
    d.exec('PRAGMA locking_mode = EXCLUSIVE');
    try {
      d.exec('BEGIN EXCLUSIVE');
    } catch (err) {
      if (isHeld((err as { errcode?: number }).errcode)) return false;
      throw err;
    }
    commitOrRollBack(d, work);
    return true;
  } finally {
    release(d);
    d.exec('PRAGMA busy_timeout = 5000');
  }
}

/**
 * Close without writing to the database file. The last connection to close moves the write-ahead
 * log into the file, so a read-only one, which cannot do that, is kept open until this one is gone.
 */
function closeUntouched(d: DatabaseSync, file: string): void {
  let reader: DatabaseSync | undefined;
  try {
    release(d);
    reader = new DatabaseSync(file, { readOnly: true });
    isEmpty(reader);
  } catch {
    // Not readable or held by another program: then this connection cannot write to it either.
  }
  d.close();
  reader?.close();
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
