import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { currentVersion } from './conversions.js';
import { convert } from './convert.js';
import { DatabaseRefusal, moveAside } from './refusal.js';
import { SCHEMA } from './schema.js';
import { BUSY_MS, inOneTransaction, isEmpty, isHeld, kindOf, release, takeSoleUse } from './transactions.js';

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
    else if (version < currentVersion()) convertWithSoleUse(d, file);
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
  if (d.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'collection_parts'").get()) return 6;
  if (d.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'scope_checks'").get()) return 5;
  // The comments came with their sets, version 3 added the findings, version 2 the number of comments of a post.
  if (d.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'comment_sets'").get()) return 4;
  if (d.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'findings'").get()) return 3;
  return d.prepare("SELECT 1 FROM pragma_table_info('collection_posts') WHERE name = 'comments'").get() ? 2 : 1;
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

/** Get the database for this start alone, and convert it unless another start has done so meanwhile. */
function convertWithSoleUse(d: DatabaseSync, file: string): void {
  takeSoleUse(d);

  const from = versionOf(d);
  refuseNewer(file, from);
  if (from === currentVersion()) return release(d);
  refuseLostVersion(file, d);
  convert(d, file, from);
}

/** The current shape for a new install, with nothing to back up. */
function create(d: DatabaseSync): void {
  inOneTransaction(d, () => {
    // Another start may have created it while this one waited for the lock.
    if (!isEmpty(d)) return;
    d.exec(SCHEMA);
    d.exec(`PRAGMA user_version = ${currentVersion()}`);
  });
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
