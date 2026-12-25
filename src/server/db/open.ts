import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { currentVersion, OLDEST_VERSION } from './conversions.js';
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
    // Read again once tables were seen: another start makes them and the number in one transaction.
    else if (refuseOld(file, d) < currentVersion()) convertWithSoleUse(d, file);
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
    let version = versionOf(d);
    refuseNewer(file, version);
    // As above, and a file without tables has not been converted either.
    if (version < currentVersion() && !isEmpty(d)) version = refuseOld(file, d);
    if (version < currentVersion()) {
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
 * Refuse a database with tables that is older than this code converts, and say its version otherwise.
 * The number and the tables are asked in one statement, so that a change by another start cannot come
 * in between.
 */
function refuseOld(file: string, d: DatabaseSync): number {
  const has = (name: string) => `EXISTS (SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = '${name}')`;
  const found = d
    .prepare(
      `SELECT (SELECT user_version FROM pragma_user_version) AS version, ${has('projects')} AS projects, ${has('runs')} AS runs,
         ${has('collections')} AS collections, ${has('collection_parts')} AS parts`,
    )
    .get() as { version: number; projects: number; runs: number; collections: number; parts: number };
  const { version } = found;
  refuseNewer(file, version);
  // The `.dump` command of sqlite3 leaves the version out, and restoring its output gives such a database.
  if (version === 0 && found.parts) {
    throw new DatabaseRefusal(
      `The database at ${file} has the tables of Digestgram 0.4.0 or newer but no version number, as after restoring it from ` +
        'the output of .dump in sqlite3. Copy the original with .backup instead. If the original is gone, open this one in an ' +
        `SQLite tool and run "PRAGMA user_version = ${OLDEST_VERSION}". The database was not changed.`,
    );
  }
  if (version >= OLDEST_VERSION) return version;
  if (!found.projects || !found.runs) {
    throw new DatabaseRefusal(
      `The database at ${file} is not one of Digestgram. Check storage.dbPath in the config file. The database was not changed.`,
    );
  }
  if (version === 0 && found.collections) {
    throw new DatabaseRefusal(
      `The database at ${file} has the tables of Digestgram 0.4.0 to 0.8.x but no version number, as after restoring it from ` +
        'the output of .dump in sqlite3. Copy the original with .backup instead. If the original is gone, start Digestgram 0.9.0 ' +
        'with this one: it says which number to set. The database was not changed.',
    );
  }
  throw new DatabaseRefusal(
    `The database at ${file} has version ${version}. This Digestgram can only open databases from version ${OLDEST_VERSION} on. ` +
      'The database was not changed. Start Digestgram 0.9.0 once with it: that version saves a backup and converts the database to ' +
      'version 6. Then start this version again. The steps are in the README under "Coming from a version before 0.9.0".',
  );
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

  const from = refuseOld(file, d);
  if (from === currentVersion()) return release(d);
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
