import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { backup, DatabaseSync, StatementSync } from 'node:sqlite';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { conversions, type Conversion } from '../src/server/db/conversions.js';
import { openCurrentReadOnly, openUpToDate } from '../src/server/db/open.js';
import { DatabaseRefusal } from '../src/server/db/refusal.js';
import { databaseShape } from './helpers/databaseShape.js';
import { buildFrozenDb, checksum, FROZEN_040_SQL, FROZEN_050_SQL, FROZEN_SQL, FROZEN_VERSION_0_SQL } from './helpers/frozenDb.js';
import { nodeArgs, stopProcess } from './helpers/serverProcess.js';
import { storedPosts } from './helpers/storedRows.js';
import { leaveChangeInWal, makeV0Database, SCHEMA_0_3_1 } from './helpers/v0Database.js';

/**
 * How a database is opened and converted, whatever the conversions do (#72). Most of it is asked of
 * `openUpToDate` in this process, with other conversions in the list where one has to fail. A real
 * start of the server is here for a refusal, and in recorded-start.test.ts for a new install and for a
 * conversion.
 *
 * What a single conversion does with old rows is not tested here. A new one brings a test of its own.
 */

const NEWEST = conversions.length;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-start-'));
const children: ChildProcess[] = [];
afterAll(async () => {
  await Promise.all(children.map((child) => stopProcess(child)));
  fs.rmSync(dir, { recursive: true, force: true });
});

/** Where a database would be, in a folder of its own that isn't there yet. */
const nowhere = () => path.join(fs.mkdtempSync(path.join(dir, 'app-')), 'data', 'digestgram.sqlite');

/** A database of version 0 with one run of two posts, or of one with `inWal`, whose second is only in the write-ahead log. */
function v0Database({ inWal = false } = {}): string {
  const file = nowhere();
  fs.mkdirSync(path.dirname(file));
  makeV0Database(file);
  if (inWal) leaveChangeInWal(file);
  return file;
}

function converted(): string {
  const file = v0Database();
  openUpToDate(file).close();
  return file;
}

const namesBeside = (file: string) => fs.readdirSync(path.dirname(file)).filter((name) => name.includes('.backup'));
const backupsOf = (file: string) => namesBeside(file).map((name) => path.join(path.dirname(file), name));

/** Change the database and close it again: a connection left open would be closed at any later moment. */
function alter(file: string, sql: string): void {
  const d = new DatabaseSync(file);
  d.exec(sql);
  d.close();
}

/** Read from a copy, so that looking does not move the write-ahead log into the file. */
function read<T>(file: string, query: (d: DatabaseSync) => T): T {
  const copy = path.join(fs.mkdtempSync(path.join(dir, 'look-')), 'copy.sqlite');
  fs.copyFileSync(file, copy);
  if (fs.existsSync(`${file}-wal`)) fs.copyFileSync(`${file}-wal`, `${copy}-wal`);
  const d = new DatabaseSync(copy);
  try {
    return query(d);
  } finally {
    d.close();
  }
}
const version = (file: string) => read(file, (d) => d.prepare('PRAGMA user_version').get()!.user_version);
const shapeOf = (file: string) => read(file, (d) => d.prepare('SELECT type, name, sql FROM sqlite_schema ORDER BY type, name').all());

const columnsOfV0 = (() => {
  const d = new DatabaseSync(':memory:');
  d.exec(SCHEMA_0_3_1);
  const columns = (table: string) => d.prepare('SELECT name FROM pragma_table_info(?)').all(table).map((c) => c.name as string);
  const of = Object.fromEntries(['settings', 'projects', 'runs', 'run_events', 'digests', 'run_channels', 'run_edges'].map((t) => [t, columns(t)]));
  d.close();
  return of;
})();

/** Every row that a database of version 0 holds, before a conversion or after it, in one form. */
function contents(file: string) {
  return read(file, (d) => {
    const all = (sql: string) => d.prepare(sql).all().map((row) => ({ ...row }));
    const isVersion0 = d.prepare("SELECT 1 FROM pragma_table_info('run_posts') WHERE name = 'msg_id'").get() !== undefined;
    const same = (table: string) => all(`SELECT ${columnsOfV0[table]!.join(', ')} FROM ${table} ORDER BY rowid`);
    const moved = (table: string, to: string) => {
      const columns = columnsOfV0[table]!;
      const inOrder = columns.map((_, i) => i + 1).join(', ');
      if (isVersion0) return all(`SELECT ${columns.join(', ')} FROM ${table} ORDER BY ${inOrder}`);
      const now = columns.map((c) => (c === 'run_id' ? 'r.id AS run_id' : `t.${c}`));
      return all(`SELECT ${now.join(', ')} FROM ${to} t LEFT JOIN runs r ON r.collection_id = t.collection_id ORDER BY ${inOrder}`);
    };
    return {
      settings: same('settings'),
      projects: same('projects'),
      runs: same('runs'),
      events: same('run_events'),
      digests: same('digests'),
      channels: moved('run_channels', 'collection_channels'),
      edges: moved('run_edges', 'collection_edges'),
      posts: storedPosts(d).map((row) => ({ ...row })),
      counters: all('SELECT * FROM sqlite_sequence'),
    };
  });
}

/** What the console got since the test began. */
let printed: string;
const real = [...conversions];
beforeEach(() => {
  printed = '';
  vi.spyOn(console, 'log').mockImplementation((line) => void (printed += `${line}\n`));
});
afterEach(() => {
  vi.restoreAllMocks();
  conversions.splice(0, conversions.length, ...real);
});

/** Put these in the place of the real conversions, until the test ends. */
const instead = (...others: Conversion[]) => void conversions.splice(0, conversions.length, ...others);

/** The words of the refusal, which is one line and all that the user sees. */
function refusal(open: () => DatabaseSync): string {
  let opened: DatabaseSync;
  try {
    opened = open();
  } catch (err) {
    expect(err).toBeInstanceOf(DatabaseRefusal);
    expect((err as Error).message).not.toContain('\n');
    return (err as Error).message;
  }
  opened.close();
  throw new Error('The database was opened.');
}

/** Refused, and the file, what is in its write-ahead log and the backups beside it are as they were. */
function refusedUntouched(file: string): string {
  const look = () => ({ bytes: checksum(file), rows: contents(file), version: version(file), backups: namesBeside(file) });
  const before = look();
  const message = refusal(() => openUpToDate(file));
  expect(look()).toEqual(before);
  return message;
}

describe('a new install', () => {
  it.each([
    ['no file', false],
    ['an empty file', true],
  ])('gets the newest version from %s, with no backup and no word of a conversion', (_name, empty) => {
    const file = nowhere();
    if (empty) {
      fs.mkdirSync(path.dirname(file));
      fs.writeFileSync(file, '');
    }
    openUpToDate(file).close();
    expect(version(file)).toBe(NEWEST);
    expect(namesBeside(file)).toEqual([]);
    expect(printed).toBe('');
  });

  it('says so when the disk is full', () => {
    const exec = DatabaseSync.prototype.exec;
    vi.spyOn(DatabaseSync.prototype, 'exec').mockImplementation(function (this: DatabaseSync, text) {
      if (text === 'BEGIN EXCLUSIVE') exec.call(this, 'PRAGMA max_page_count = 10');
      exec.call(this, text);
    });
    expect(refusal(() => openUpToDate(nowhere()))).toMatch(/Could not open the database.*database or disk is full/);
  });
});

function expectSound(file: string): void {
  read(file, (d) => {
    expect(d.prepare('PRAGMA integrity_check').all().map((r) => r.integrity_check)).toEqual(['ok']);
    expect(d.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });
}

/** Every row of every table with its row id, without computed columns: the one of the guard fails when read. */
function rows(file: string) {
  return read(file, (d) =>
    d
      .prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'table' ORDER BY name")
      .all()
      .map(({ name, sql }) => {
        const columns = d.prepare('SELECT name FROM pragma_table_info(?)').all(name as string).map((c) => c.name as string);
        if (!/WITHOUT ROWID\s*$/.test(sql as string)) columns.unshift('rowid');
        const inOrder = columns.map((_, i) => i + 1).join(', ');
        return { name, rows: d.prepare(`SELECT ${columns.join(', ')} FROM ${name} ORDER BY ${inOrder}`).all() };
      }),
  );
}

describe('a database of version 6', () => {
  /** The frozen database, closed, in a folder of its own. */
  function frozen(sql: string): string {
    const folder = path.dirname(nowhere());
    fs.mkdirSync(folder);
    const built = buildFrozenDb(folder, sql);
    built.close();
    return built.file;
  }

  it.each([
    ['0.3.1', FROZEN_SQL],
    ['0.4.0', FROZEN_040_SQL],
    ['0.5.0', FROZEN_050_SQL],
  ])('a new database has the shape of the frozen one, with the data of %s', (_release, sql) => {
    const file = frozen(sql);
    const before = rows(file);

    openUpToDate(file).close();

    const fresh = nowhere();
    openUpToDate(fresh).close();
    expect(read(file, databaseShape)).toEqual(read(fresh, databaseShape));
    expect(version(file)).toBe(version(fresh));
    expect(rows(file)).toEqual(before);
    expectSound(file);
  });

  it('a database of version 6 is left as it is, byte for byte, when it is opened', () => {
    const file = frozen(FROZEN_SQL);
    const before = checksum(file);

    openUpToDate(file).close();

    expect(checksum(file)).toBe(before);
    expect(namesBeside(file)).toEqual([]);
  });
});

describe('the whole way', () => {
  it('brings a database of version 0 to the newest one, with every row and the shape of a new database', () => {
    const file = nowhere();
    fs.mkdirSync(path.dirname(file));
    alter(file, fs.readFileSync(FROZEN_VERSION_0_SQL, 'utf8'));
    const before = contents(file);
    // The database isn't empty of anything.
    for (const [what, rows] of Object.entries(before)) expect(rows.length, what).toBeGreaterThan(0);

    openUpToDate(file).close();

    expect(version(file)).toBe(NEWEST);
    expect(contents(file)).toEqual(before);
    const fresh = nowhere();
    openUpToDate(fresh).close();
    expect(read(file, databaseShape)).toEqual(read(fresh, databaseShape));
    expectSound(file);
  });
});

describe('a conversion', () => {
  it('comes after a backup that holds what was still in the write-ahead log', () => {
    const file = v0Database({ inWal: true });
    fs.chmodSync(file, 0o660);
    const original = contents(file);
    expect(original.posts.map((p) => [p.rowid, p.msg_id])).toEqual([[2, 2], [3, 3]]);

    const d = openUpToDate(file);
    // The database is given back: another program can write while the app runs.
    const other = new DatabaseSync(file);
    other.exec("INSERT INTO settings VALUES ('made', 'by another')");
    other.close();
    d.exec("DELETE FROM settings WHERE key = 'made'");
    d.close();

    const [saved, ...more] = backupsOf(file);
    expect(more).toEqual([]);
    expect(path.basename(saved!)).toMatch(/^digestgram\.v0-\d{8}T\d{6}Z\.backup\.sqlite$/);
    expect(printed).toContain(`Converting the database at ${file} from version 0 to ${NEWEST}.`);
    expect(printed).toContain(saved);
    expect(printed).toContain(`together with ${file}-wal and ${file}-shm if they are there, copy the backup to ${file}`);
    expect(contents(saved!)).toEqual(original);
    expect(version(saved!)).toBe(0);
    expect(fs.statSync(saved!).mode & 0o777).toBe(0o660);
    expect(version(file)).toBe(NEWEST);
    expect(contents(file)).toEqual(original);
  });

  it('happens once: the next start converts nothing and makes no second backup', () => {
    const file = converted();
    const before = { rows: contents(file), shape: shapeOf(file) };
    printed = '';
    openUpToDate(file).close();
    expect(printed).toBe('');
    expect({ rows: contents(file), shape: shapeOf(file) }).toEqual(before);
    expect(namesBeside(file)).toHaveLength(1);
  });

  it('is not done again by a start that waited while another one did it', () => {
    const file = v0Database();
    alter(file, 'PRAGMA journal_mode = DELETE');
    const exec = DatabaseSync.prototype.exec;
    // This start has seen version 0. Before it gets the database for itself, the other one converts.
    vi.spyOn(DatabaseSync.prototype, 'exec').mockImplementationOnce(exec).mockImplementationOnce(function (this: DatabaseSync, text) {
      expect(text).toBe('PRAGMA locking_mode = EXCLUSIVE');
      openUpToDate(file).close();
      exec.call(this, text);
    });
    openUpToDate(file).close();
    expect(version(file)).toBe(NEWEST);
    expect(namesBeside(file)).toHaveLength(1);
    expect(printed.match(/Converting/g)).toHaveLength(1);
  });

  it('never replaces a file that has the name of the backup', () => {
    const file = v0Database();
    const names = Array.from({ length: 60 }, (_, s) => {
      const time = new Date(Date.now() + s * 1000).toISOString().replace(/[-:]|\.\d+/g, '');
      return path.join(path.dirname(file), `digestgram.v0-${time}.backup.sqlite`);
    });
    for (const name of names) fs.writeFileSync(name, 'earlier backup');

    openUpToDate(file).close();

    expect(names.map((name) => fs.readFileSync(name, 'utf8'))).toEqual(names.map(() => 'earlier backup'));
    expect(namesBeside(file)).toHaveLength(61);
  });

  it('keeps everything next to the real file when the database is reached through a symbolic link', () => {
    const real = v0Database();
    fs.chmodSync(real, 0o600);
    const link = nowhere();
    fs.mkdirSync(path.dirname(link));
    fs.symlinkSync(real, link);

    openUpToDate(link).close();

    expect(namesBeside(link)).toEqual([]);
    expect(fs.statSync(backupsOf(real)[0]!).mode & 0o777).toBe(0o600);
    const realPath = fs.realpathSync(real);
    expect(printed).toContain(`together with ${realPath}-wal and ${realPath}-shm if they are there, copy the backup to ${realPath}`);
  });

  it('works where a directory cannot be opened, as on Windows', () => {
    const file = v0Database();
    const openSync = fs.openSync;
    vi.spyOn(fs, 'openSync').mockImplementation((what, ...rest) => {
      if (fs.statSync(what, { throwIfNoEntry: false })?.isDirectory()) throw new Error('illegal operation on a directory');
      return openSync(what, ...rest);
    });
    openUpToDate(file).close();
    expect(version(file)).toBe(NEWEST);
    expect(namesBeside(file)).toHaveLength(1);
  });
});

/** Changes a lot, so that SQLite writes pages out before the commit, as a large conversion does, and then fails. */
const FAILING: Conversion = {
  apply(d) {
    d.exec('PRAGMA cache_size = 1');
    d.exec('CREATE TABLE half_done (x); INSERT INTO half_done VALUES (zeroblob(500000)); DELETE FROM run_posts');
  },
  check() {
    throw new Error('2 posts went in and 0 came out');
  },
};
/** SQLite reports a full disk and a file at its page limit with the same error. */
const FULL_DISK: Conversion = {
  apply: (d) => d.exec('PRAGMA max_page_count = 40; CREATE TABLE large (x); INSERT INTO large VALUES (zeroblob(500000))'),
};

describe('a conversion that fails', () => {
  it.each([
    ['with changes in the write-ahead log', true],
    ['in rollback mode', false],
  ])('leaves the file as it was, and no backup of its own, %s', (_name, inWal) => {
    const file = v0Database({ inWal });
    if (!inWal) alter(file, 'PRAGMA journal_mode = DELETE');
    const earlier = path.join(path.dirname(file), 'digestgram.v0-20260101T000000Z.backup.sqlite');
    fs.writeFileSync(earlier, 'earlier backup');
    instead(FAILING);

    expect(refusedUntouched(file)).toMatch(/failed: 2 posts went in and 0 came out\. The database was not changed.*no backup is needed/);
    expect(fs.readFileSync(earlier, 'utf8')).toBe('earlier backup');
  });

  it('goes back to the old version when it is the second of two', () => {
    const file = v0Database({ inWal: true });
    instead({ apply: (d) => d.exec("CREATE TABLE added (x); UPDATE run_posts SET text = 'converted'") }, FAILING);
    expect(refusedUntouched(file)).toMatch(/failed: 2 posts went in and 0 came out\. The database was not changed/);
    expect(printed).toContain('from version 0 to 2.');
  });

  it('leaves the file as it was when the disk is full', () => {
    const file = v0Database();
    instead(FULL_DISK);
    expect(refusedUntouched(file)).toMatch(/failed: database or disk is full\. The database was not changed/);
  });

  it('keeps the backup and names it when the database was changed all the same', () => {
    const file = v0Database();
    const original = contents(file);
    instead({
      apply(d) {
        d.exec('DELETE FROM run_posts WHERE msg_id = 2; COMMIT');
        throw new Error('interrupted');
      },
    });

    const message = refusal(() => openUpToDate(file));

    expect(message).toMatch(/failed: interrupted\./);
    expect(message).not.toMatch(/not changed|no backup is needed/);
    const [saved] = backupsOf(file);
    expect(message).toContain(saved);
    expect(contents(saved!)).toEqual(original);
  });

  // Of today's version, with the guard for versions up to 0.3.x in it, which can't be read like other tables.
  it('leaves a database of the newest version as it was, when it is the next one', () => {
    const file = converted();
    conversions.push({
      apply(d) {
        d.exec('CREATE TABLE added (x)');
        throw new Error('the next conversion failed');
      },
    });
    expect(refusedUntouched(file)).toMatch(/failed: the next conversion failed\. The database was not changed.*no backup is needed/);
  });

  it('changes nothing when its process is killed, and the next start converts', { timeout: 60_000 }, async () => {
    const file = v0Database({ inWal: true });
    const before = { rows: contents(file), shape: shapeOf(file) };
    const child = spawn(process.execPath, [...nodeArgs('tests/helpers/hangingConversion.ts'), file]);
    children.push(child);
    let out = '';
    await new Promise<void>((resolve, reject) => {
      child.stdout.on('data', (chunk) => (out += chunk).includes('HANGS') && resolve());
      child.on('close', () => reject(new Error(`It ended before it was killed.\n${out}`)));
    });
    await stopProcess(child);

    expect(version(file)).toBe(0);
    expect({ rows: contents(file), shape: shapeOf(file) }).toEqual(before);
    expect(contents(backupsOf(file)[0]!)).toEqual(before.rows);

    openUpToDate(file).close();
    expect(version(file)).toBe(NEWEST);
    expect(contents(file)).toEqual(before.rows);
  });
});

/** Another program on the database, in its own process, until the tests end. */
async function otherProgram(file: string, sql: string): Promise<void> {
  const code = `
    const { DatabaseSync } = require('node:sqlite');
    const d = new DatabaseSync(${JSON.stringify(file)});
    d.exec(${JSON.stringify(sql)});
    process.stdout.write('open');
    setInterval(() => {}, 1000);
  `;
  const child = spawn(process.execPath, ['-e', code]);
  children.push(child);
  await new Promise((resolve) => child.stdout.once('data', resolve));
}

describe('a database that cannot be converted or opened', () => {
  it('is refused when it is no database', () => {
    const file = nowhere();
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, 'shopping list\n'.repeat(100));
    const before = checksum(file);
    expect(refusal(() => openUpToDate(file))).toMatch(/is not a SQLite database/);
    expect(checksum(file)).toBe(before);
  });

  it('is refused when it is newer, also by a script', () => {
    const file = v0Database();
    alter(file, `PRAGMA user_version = ${NEWEST + 1}`);
    leaveChangeInWal(file);
    const message = refusedUntouched(file);
    expect(message).toMatch(new RegExp(`has version ${NEWEST + 1}, newer than this Digestgram understands`));
    // A backup copied over the database while the old -wal is still there reads like the database it replaced.
    expect(message).toContain(`together with ${file}-wal and ${file}-shm if they are there, and copy the backup to ${file}`);
    expect(refusal(() => openCurrentReadOnly(file))).toMatch(/newer than this Digestgram understands/);
  });

  // What restoring the output of sqlite3's .dump leaves. A new version needs a line in `versionOfShape`.
  it.each(conversions.map((_, i) => i + 1))('is refused when it has the tables of version %i but no version, and opens once that is set as it says', (n) => {
    const file = v0Database();
    const d = new DatabaseSync(file);
    d.exec('PRAGMA foreign_keys = OFF');
    for (const conversion of conversions.slice(0, n)) {
      conversion.apply(d);
      conversion.check?.(d);
    }
    // .dump leaves out the row in the guard for old versions too.
    d.exec('DELETE FROM run_posts; PRAGMA journal_mode = DELETE');
    d.close();
    const original = contents(file);

    const message = refusedUntouched(file);
    expect(message).toMatch(/tables of Digestgram 0\.4\.0 or newer but no version number.*\.dump.*The database was not changed/);
    expect(message).toContain(`"PRAGMA user_version = ${n}"`);
    expect(refusal(() => openCurrentReadOnly(file))).toBe(message);
    expect(printed).toBe('');

    alter(file, /"(PRAGMA [^"]+)"/.exec(message)![1]!);
    openUpToDate(file).close();
    expect(version(file)).toBe(NEWEST);
    expect(contents(file)).toEqual(original);
  });

  it('is refused without the disk space for the conversion', () => {
    const file = v0Database({ inWal: true });
    vi.spyOn(fs, 'statfsSync').mockReturnValue({ bavail: 100, bsize: 4096 } as fs.StatsFs);
    expect(refusedUntouched(file)).toMatch(/Not enough free disk space/);
  });

  it('is refused when the backup cannot be written, with nothing left that looks like one', () => {
    const file = v0Database({ inWal: true });
    const run = StatementSync.prototype.run;
    vi.spyOn(StatementSync.prototype, 'run').mockImplementation(function (this: StatementSync, ...args: unknown[]) {
      const result = run.apply(this, args as Parameters<typeof run>);
      if (this.sourceSQL.startsWith('VACUUM INTO')) throw new Error('no space left on device');
      return result;
    });
    expect(refusedUntouched(file)).toMatch(/Could not write the backup.*no space left/);
  });

  it.each([
    ['an idle connection in WAL mode', 'SELECT count(*) FROM runs'],
    ['a reader in rollback mode', 'PRAGMA journal_mode = DELETE; BEGIN; SELECT count(*) FROM runs'],
    ['a writer in rollback mode', 'PRAGMA journal_mode = DELETE; BEGIN IMMEDIATE'],
  ])('is refused while another program has it open: %s', async (_name, sql) => {
    const file = v0Database();
    await otherProgram(file, sql);
    // Waiting for the other program would only take time here: it never lets go.
    const exec = DatabaseSync.prototype.exec;
    vi.spyOn(DatabaseSync.prototype, 'exec').mockImplementation(function (this: DatabaseSync, text) {
      exec.call(this, text.replace(/^PRAGMA busy_timeout = \d+$/, 'PRAGMA busy_timeout = 50'));
    });
    const before = checksum(file);

    expect(refusal(() => openUpToDate(file))).toMatch(/Another program has the database/);

    expect(checksum(file)).toBe(before);
    expect(namesBeside(file)).toEqual([]);
  });
});

/** Run a script of the repo until it ends, with a config that points at this database and nothing of the developer's setup. */
async function runScript(script: string, file: string, args: string[] = []) {
  const home = path.dirname(path.dirname(file));
  const config = path.join(home, 'config.yaml');
  fs.writeFileSync(config, JSON.stringify({ server: { port: 0 }, storage: { dbPath: file, sessionPath: path.join(home, 'telegram.session') } }));
  const child = spawn(process.execPath, [...nodeArgs(script), ...args], { cwd: home, env: { PATH: process.env.PATH, HOME: home, CONFIG_PATH: config } });
  children.push(child);
  let out = '';
  let err = '';
  child.stdout.on('data', (chunk) => {
    out += chunk;
    if (out.includes('config   :')) child.kill('SIGKILL'); // a server that listens
  });
  child.stderr.on('data', (chunk) => (err += chunk));
  const code = await new Promise((resolve) => child.on('close', resolve));
  return { code, err };
}

// Processes on a busy machine take longer than the default of 5 s.
describe.concurrent('a refusal', { timeout: 30_000 }, () => {
  it.each([
    ['the server', 'src/server/main.ts', NEWEST + 1, /newer than this Digestgram understands/],
    ['a script', 'scripts/writer-ab.ts', 0, /has not been converted yet/],
    ['a script', 'scripts/verify-writer.ts', 0, /has not been converted yet/],
    ['a script', 'scripts/diagnose-reasoning.ts', 0, /has not been converted yet/],
    ['a script', 'scripts/live-probe.ts', 0, /has not been converted yet/],
  ])('ends %s with exit code 1 and one line, with no stack trace, and writes nothing: %s', async (_name, script, stored, message) => {
    const file = v0Database();
    alter(file, `PRAGMA user_version = ${stored}`);
    leaveChangeInWal(file);
    const before = checksum(file);
    const args = script === 'scripts/writer-ab.ts' ? ['--db', file] : ['run_a'];

    const { code, err } = await runScript(script, file, args);

    expect(code, err).toBe(1);
    expect(err).toMatch(message);
    expect(err.trim().split('\n')).toHaveLength(1);
    expect(checksum(file)).toBe(before);
    expect(namesBeside(file)).toEqual([]);
  });
});

/**
 * What release 0.3.1 does with the database when it starts, frozen here: the pragmas and then every
 * statement in one go, as it did. A process of its own that does not close, like a server that dies.
 */
function startOf031(file: string): { code: number | null; err: string } {
  const code = `
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(${JSON.stringify(file)});
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA foreign_keys = ON');
    db.exec('PRAGMA busy_timeout = 5000');
    db.exec(${JSON.stringify(SCHEMA_0_3_1)});
  `;
  const result = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8' });
  return { code: result.status, err: result.stderr };
}

const MESSAGE =
  'This database was made or converted by Digestgram 0.4.0 or newer. Start that version. ' +
  'To go back after a conversion, move this database into another folder, together with its -wal and -shm files, ' +
  'and copy the *.backup.sqlite file to where the database was.';

describe('versions up to 0.3.x', () => {
  const fresh = () => {
    const file = nowhere();
    openUpToDate(file).close();
    return file;
  };

  it.each([
    ['a converted database', converted],
    ['a new database', fresh],
  ])('stop at their start on %s with a message, and change nothing', (_name, make) => {
    const file = make();
    const before = { bytes: checksum(file), shape: shapeOf(file) };

    const result = startOf031(file);

    expect(result.code).not.toBe(0);
    expect(result.err).toContain(MESSAGE);
    expect({ bytes: checksum(file), shape: shapeOf(file) }).toEqual(before);
  });

  it('work again after going back as the console says, and the converted database can be put back', () => {
    const file = converted();
    const folder = path.dirname(file);
    // Changed by a process that ends without closing, so that the change is only in the -wal file.
    const change = `new (require('node:sqlite').DatabaseSync)(${JSON.stringify(file)}).exec("INSERT INTO settings VALUES ('made', 'later')")`;
    spawnSync(process.execPath, ['-e', `${change}; process.kill(process.pid, 'SIGKILL')`]);
    const original = contents(file);
    expect(original.settings).toEqual([{ key: 'made', value: 'later' }]);
    const [saved] = backupsOf(file);
    const moveDatabase = (from: string, to: string) => {
      fs.mkdirSync(to, { recursive: true });
      for (const name of fs.readdirSync(from).filter((n) => n.startsWith('digestgram.sqlite'))) {
        fs.renameSync(path.join(from, name), path.join(to, name));
      }
    };

    moveDatabase(folder, path.join(folder, 'converted'));
    fs.copyFileSync(saved!, file);
    expect(startOf031(file)).toEqual({ code: 0, err: '' });

    moveDatabase(folder, path.join(folder, 'old'));
    moveDatabase(path.join(folder, 'converted'), folder);
    printed = '';
    openUpToDate(file).close();
    expect(printed).toBe('');
    expect(contents(file)).toEqual(original);
  });

  it('leave checking, compacting and backing up of a database working', async () => {
    const file = converted();
    const d = new DatabaseSync(file);
    const copy = path.join(path.dirname(file), 'vacuumed.sqlite');
    const saved = path.join(path.dirname(file), 'saved.sqlite');

    expect(d.prepare('PRAGMA integrity_check').all().map((r) => r.integrity_check)).toEqual(['ok']);
    expect(d.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    d.exec('VACUUM');
    d.prepare('VACUUM INTO ?').run(copy);
    await backup(d, saved);
    d.close();

    // Both copies are still guarded.
    for (const one of [file, copy, saved]) expect(startOf031(one).err).toContain(MESSAGE);
  });
});
