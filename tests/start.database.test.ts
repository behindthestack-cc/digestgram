import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { leaveChangeInWal, makeV0Database } from './helpers/v0Database.js';

/** What the start does with the database, asked of the real server as a process (#72). */

const root = process.cwd();
const tsx = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
const config = fs.readFileSync(path.join(root, 'config', 'config.yaml'), 'utf8');
const children: ChildProcess[] = [];

// Not after each test: they run at the same time.
afterAll(() => Promise.all(children.map(stop)));

function stop(child: ChildProcess): Promise<unknown> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  const gone = new Promise((resolve) => child.once('exit', resolve));
  child.kill('SIGKILL');
  return gone;
}

/** A directory of its own with a config that points into it. Nothing of the developer's setup is read. */
function install() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-start-'));
  const file = path.join(dir, 'data', 'digestgram.sqlite');
  const configPath = path.join(dir, 'config.yaml');
  fs.writeFileSync(
    configPath,
    config
      .replace('./data/digestgram.sqlite', file)
      .replace('./data/telegram.session', path.join(dir, 'telegram.session'))
      .replace(/^ {2}port: \d+/m, '  port: 0'),
  );
  return { dir, file, configPath };
}
type Install = ReturnType<typeof install>;

function withV0Database(): Install {
  const app = install();
  fs.mkdirSync(path.dirname(app.file));
  makeV0Database(app.file);
  return app;
}

interface Start {
  /** The exit code, or null when the server is listening. */
  code: number | null;
  out: string;
  err: string;
}

/** Start the server and wait until it listens or ends; a listening one is stopped again. */
async function start(app: Install, preload?: string, script = 'src/server/main.ts', args: string[] = []): Promise<Start> {
  const preloads = preload ? ['--import', pathToFileURL(path.join(root, 'tests', 'helpers', preload)).href] : [];
  const child = spawn(process.execPath, ['--import', tsx, ...preloads, path.join(root, script), ...args], {
    cwd: app.dir,
    env: { PATH: process.env.PATH, HOME: app.dir, CONFIG_PATH: app.configPath },
  });
  children.push(child);
  let out = '';
  let err = '';
  const code = await new Promise<number | null>((resolve) => {
    child.stdout.on('data', (chunk) => {
      out += chunk;
      if (out.includes('config   :')) resolve(null);
    });
    child.stderr.on('data', (chunk) => (err += chunk));
    child.on('close', resolve);
  });
  await stop(child);
  return { code, out, err };
}

const checksum = (file: string) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const backups = (app: Install) => fs.readdirSync(path.dirname(app.file)).filter((name) => name.includes('.backup'));

/** Change the database and close it again: a connection left open would be closed at any later moment. */
function alter(file: string, sql: string): void {
  const d = new DatabaseSync(file);
  d.exec(sql);
  d.close();
}

/** Read from a copy, so that looking does not move the write-ahead log into the file. */
function read<T>(file: string, query: (d: DatabaseSync) => T): T {
  const copy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-look-')), 'copy.sqlite');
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
const contents = (file: string) =>
  read(file, (d) => ({
    posts: d.prepare('SELECT rowid, * FROM run_posts ORDER BY rowid').all(),
    events: d.prepare('SELECT * FROM run_events').all(),
    counters: d.prepare('SELECT * FROM sqlite_sequence').all(),
  }));

/** A refusal is exit code 1 and one line, with no stack trace. */
function expectRefusal(result: Start, message: RegExp): void {
  expect(result.code).toBe(1);
  expect(result.err).toMatch(message);
  expect(result.err.trim().split('\n')).toHaveLength(1);
}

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

// Processes on a busy machine: the default of 5 s is too close to what waiting for a lock takes.
const slow = { timeout: 30_000 };

describe.concurrent('the start of the server', slow, () => {
  it('gives a new install the current version, with no backup and no word of a conversion', async () => {
    const app = install();
    const result = await start(app);
    expect(result.code).toBeNull();
    expect(result.out).not.toMatch(/convert|backup/i);
    expect(version(app.file)).toBe(1);
    expect(backups(app)).toEqual([]);
  });

  it('takes an empty file for a new install', async () => {
    const app = install();
    fs.mkdirSync(path.dirname(app.file));
    fs.writeFileSync(app.file, '');
    const result = await start(app);
    expect(result.code).toBeNull();
    expect(result.out).not.toMatch(/convert|backup/i);
    expect(version(app.file)).toBe(1);
  });

  it('refuses a file that is no database and leaves it alone', async () => {
    const app = install();
    fs.mkdirSync(path.dirname(app.file));
    fs.writeFileSync(app.file, 'shopping list\n'.repeat(100));
    const before = checksum(app.file);
    expectRefusal(await start(app), /is not a SQLite database/);
    expect(checksum(app.file)).toBe(before);
  });

  it('converts a version-0 database, after a backup that holds what was still in the write-ahead log', async () => {
    const app = withV0Database();
    leaveChangeInWal(app.file);
    fs.chmodSync(app.file, 0o660);
    const original = contents(app.file);
    expect(original.posts.map((p) => [p.rowid, p.msg_id])).toEqual([[2, 2], [3, 3]]);

    const result = await start(app);

    expect(result.code).toBeNull();
    const [backup, ...more] = backups(app);
    expect(more).toEqual([]);
    expect(backup).toMatch(/^digestgram\.v0-\d{8}T\d{6}Z\.backup\.sqlite$/);
    const backupFile = path.join(path.dirname(app.file), backup!);
    expect(result.out).toContain(`Converting the database at ${app.file} from version 0 to 1.`);
    expect(result.out).toContain(backupFile);
    expect(result.out).toContain(`remove ${app.file}-wal and ${app.file}-shm`);
    expect(contents(backupFile)).toEqual(original);
    expect(version(backupFile)).toBe(0);
    expect(fs.statSync(backupFile).mode & 0o777).toBe(0o660);
    expect(version(app.file)).toBe(1);
    expect(contents(app.file)).toEqual(original);
  });

  it('converts nothing and makes no second backup at the second start', async () => {
    const app = withV0Database();
    await start(app);
    const result = await start(app);
    expect(result.code).toBeNull();
    expect(result.out).not.toMatch(/convert|backup/i);
    expect(backups(app)).toHaveLength(1);
  });

  it('never replaces a file that has the name of the backup', async () => {
    const app = withV0Database();
    const names = Array.from({ length: 60 }, (_, s) => {
      const time = new Date(Date.now() + s * 1000).toISOString().replace(/[-:]|\.\d+/g, '');
      return path.join(path.dirname(app.file), `digestgram.v0-${time}.backup.sqlite`);
    });
    for (const name of names) fs.writeFileSync(name, 'earlier backup');

    expect((await start(app)).code).toBeNull();

    expect(names.map((name) => fs.readFileSync(name, 'utf8'))).toEqual(names.map(() => 'earlier backup'));
    expect(backups(app)).toHaveLength(61);
  });

  it('refuses a newer database', async () => {
    const app = withV0Database();
    alter(app.file, 'PRAGMA user_version = 99');
    leaveChangeInWal(app.file);
    const before = checksum(app.file);

    expectRefusal(await start(app), /has version 99, newer than this Digestgram understands/);

    expect(checksum(app.file)).toBe(before);
    expect(contents(app.file).posts).toHaveLength(2);
    expect(backups(app)).toEqual([]);
  });

  it('refuses to convert without the disk space for it', async () => {
    const app = withV0Database();
    leaveChangeInWal(app.file);
    const before = checksum(app.file);

    expectRefusal(await start(app, 'preloadNoDiskSpace.ts'), /Not enough free disk space/);

    expect(checksum(app.file)).toBe(before);
    expect(contents(app.file).posts).toHaveLength(2);
    expect(backups(app)).toEqual([]);
  });

  it.each([
    ['an idle connection in WAL mode', 'SELECT count(*) FROM runs'],
    ['a reader in rollback mode', 'PRAGMA journal_mode = DELETE; BEGIN; SELECT count(*) FROM runs'],
    ['a writer in rollback mode', 'PRAGMA journal_mode = DELETE; BEGIN IMMEDIATE'],
  ])('refuses while another program has the database open: %s', async (_name, sql) => {
    const app = withV0Database();
    await otherProgram(app.file, sql);
    const before = checksum(app.file);

    expectRefusal(await start(app), /Another program has the database/);

    expect(checksum(app.file)).toBe(before);
    expect(backups(app)).toEqual([]);
  });

  it.each([
    ['with changes in the write-ahead log', true],
    ['in rollback mode', false],
  ])('leaves the file as it was, and no backup, when the conversion fails halfway, %s', async (_name, wal) => {
    const app = withV0Database();
    if (wal) leaveChangeInWal(app.file);
    else alter(app.file, 'PRAGMA journal_mode = DELETE');
    const earlier = path.join(path.dirname(app.file), 'digestgram.v0-20260101T000000Z.backup.sqlite');
    fs.writeFileSync(earlier, 'earlier backup');
    const before = checksum(app.file);
    const original = contents(app.file);

    const result = await start(app, 'preloadFailingConversion.ts');

    expectRefusal(result, /failed: 2 posts went in and 0 came out\. The database was not changed.*no backup is needed/);
    expect(checksum(app.file)).toBe(before);
    expect(contents(app.file)).toEqual(original);
    expect(version(app.file)).toBe(0);
    expect(backups(app)).toEqual([path.basename(earlier)]);
    expect(fs.readFileSync(earlier, 'utf8')).toBe('earlier backup');
  });

  it('goes back to the old version when the second of two conversions fails', async () => {
    const app = withV0Database();
    leaveChangeInWal(app.file);
    const before = checksum(app.file);
    const original = contents(app.file);

    const result = await start(app, 'preloadSecondConversionFails.ts');

    expectRefusal(result, /failed: the second conversion lost posts\. The database was not changed/);
    expect(result.out).toContain('from version 0 to 2.');
    expect(checksum(app.file)).toBe(before);
    expect(contents(app.file)).toEqual(original);
    expect(version(app.file)).toBe(0);
    expect(backups(app)).toEqual([]);
  });

  it('keeps the backup and names it when a failed conversion did change the database', async () => {
    const app = withV0Database();
    const original = contents(app.file);

    const result = await start(app, 'preloadCommittedConversion.ts');

    expectRefusal(result, /failed: interrupted\./);
    expect(result.err).not.toMatch(/not changed|no backup is needed/);
    const [backup] = backups(app);
    expect(result.err).toContain(path.join(path.dirname(app.file), backup!));
    expect(contents(path.join(path.dirname(app.file), backup!))).toEqual(original);
  });

  it('leaves the file as it was when the disk is full during the conversion', async () => {
    const app = withV0Database();
    const before = checksum(app.file);

    expectRefusal(await start(app, 'preloadFullDisk.ts'), /failed: database or disk is full\. The database was not changed/);

    expect(checksum(app.file)).toBe(before);
    expect(backups(app)).toEqual([]);
  });

  it('says so when the disk is full during a new install', async () => {
    expectRefusal(await start(install(), 'preloadFullDisk.ts'), /Could not open the database.*database or disk is full/);
  });

  it('keeps everything next to the real file when the database is reached through a symbolic link', async () => {
    const app = install();
    const real = path.join(app.dir, 'elsewhere', 'real.sqlite');
    for (const file of [app.file, real]) fs.mkdirSync(path.dirname(file));
    makeV0Database(real);
    fs.chmodSync(real, 0o600);
    fs.symlinkSync(real, app.file);

    const result = await start(app);

    expect(result.code).toBeNull();
    expect(backups(app)).toEqual([]);
    const realPath = fs.realpathSync(real);
    const [backup] = fs.readdirSync(path.dirname(real)).filter((name) => name.includes('.backup'));
    expect(fs.statSync(path.join(path.dirname(real), backup!)).mode & 0o777).toBe(0o600);
    expect(result.out).toContain(`put the backup in place of ${realPath}, remove ${realPath}-wal and ${realPath}-shm`);
  });

  it('converts where a directory cannot be opened', async () => {
    const app = withV0Database();
    const result = await start(app, 'preloadNoDirectorySync.ts');
    expect(result.code, result.err).toBeNull();
    expect(backups(app)).toHaveLength(1);
  });

  it('leaves nothing that looks like a backup when writing it fails', async () => {
    const app = withV0Database();
    leaveChangeInWal(app.file);
    const before = checksum(app.file);

    expectRefusal(await start(app, 'preloadFailingBackup.ts'), /Could not write the backup.*no space left/);

    expect(checksum(app.file)).toBe(before);
    expect(backups(app)).toEqual([]);
  });
});

describe.concurrent('a script that opens the database', slow, () => {
  it.each([
    ['scripts/writer-ab.ts', 0, /has not been converted yet/],
    ['scripts/writer-ab.ts', 99, /newer than this Digestgram understands/],
    ['scripts/verify-writer.ts', 0, /has not been converted yet/],
    ['scripts/diagnose-reasoning.ts', 0, /has not been converted yet/],
    ['scripts/live-probe.ts', 0, /has not been converted yet/],
  ])('refuses in one line and writes nothing: %s, version %i', async (script, stored, message) => {
    const app = withV0Database();
    alter(app.file, `PRAGMA user_version = ${stored}`);
    leaveChangeInWal(app.file);
    const before = checksum(app.file);
    const args = script === 'scripts/writer-ab.ts' ? ['--db', app.file] : ['run_a'];

    expectRefusal(await start(app, undefined, script, args), message);

    expect(checksum(app.file)).toBe(before);
    expect(backups(app)).toEqual([]);
  });
});
