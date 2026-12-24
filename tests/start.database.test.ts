import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import {
  storedAnalyses,
  storedDigests,
  storedFilterVerdicts,
  storedPointers,
  storedPosts,
  storedVerdictPosts,
} from './helpers/storedRows.js';
import { leaveChangeInWal, makeV0Database, SCHEMA_0_3_1 } from './helpers/v0Database.js';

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
    posts: storedPosts(d),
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
    expect(result.out).toContain(`together with ${app.file}-wal and ${app.file}-shm if they are there, copy the backup to ${app.file}`);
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

    const refused = await start(app);

    expectRefusal(refused, /has version 99, newer than this Digestgram understands/);
    // A backup copied over the database while the old -wal is still there reads like the database it replaced.
    expect(refused.err).toContain(`together with ${app.file}-wal and ${app.file}-shm if they are there, and copy the backup to ${app.file}`);

    expect(checksum(app.file)).toBe(before);
    expect(contents(app.file).posts).toHaveLength(2);
    expect(backups(app)).toEqual([]);
  });

  it('refuses a converted database that lost its version, and opens it once that is set as it says', async () => {
    const app = withV0Database();
    await start(app);
    const original = contents(app.file);
    // What restoring the output of sqlite3's .dump leaves: no version, and no row in the guard for old versions.
    alter(app.file, 'DELETE FROM run_posts; PRAGMA user_version = 0; PRAGMA journal_mode = DELETE');
    const before = checksum(app.file);

    const refused = await start(app);

    expectRefusal(refused, /tables of Digestgram 0\.4\.0 or newer but no version number.*\.dump.*The database was not changed/);
    expect(refused.out).not.toMatch(/convert/i);
    expectRefusal(await start(app, undefined, 'scripts/writer-ab.ts', ['--db', app.file]), /but no version number/);
    expect(checksum(app.file)).toBe(before);
    expect(backups(app)).toHaveLength(1);

    alter(app.file, /"(PRAGMA [^"]+)"/.exec(refused.err)![1]!);
    const result = await start(app);

    expect(result.code, result.err).toBeNull();
    expect(result.out).not.toMatch(/convert/i);
    expect(contents(app.file)).toEqual(original);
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

  it.each([
    ['one post is lost', 'DELETE FROM collection_posts WHERE msg_id = 2', /posts: 1 missing, for example post 2 of run run_a/],
    ['one text is changed', "UPDATE collection_posts SET text = 'other words' WHERE msg_id = 3", /posts: 1 missing, for example post 3 of run run_a.*1 too many/],
    ['one row is too many', "INSERT INTO collection_edges SELECT collection_id, '-1001', '-1002' FROM runs", /edges: 1 too many, for example -1001 to -1002 of run run_a/],
    ['a run got no collection', 'UPDATE runs SET collection_id = NULL', /runs: 1 missing, for example run run_a/],
    ['a collection got no snapshot', 'UPDATE collections SET snapshot = NULL', /snapshots of collections: 1 missing or unreadable, for example col_run_a/],
    ['a snapshot lost a value', "UPDATE selections SET snapshot = json_remove(snapshot, '$.jev.model')", /snapshots of selections: 1 missing or unreadable, for example sel_run_a/],
  ])('rolls the conversion back when the comparison finds that %s', async (_name, sql, message) => {
    const app = withV0Database();
    // Posts 2 and 3; the numbers in the messages are the posts' own.
    leaveChangeInWal(app.file);
    fs.writeFileSync(path.join(app.dir, 'break.sql'), sql);
    const before = checksum(app.file);
    const original = contents(app.file);

    const result = await start(app, 'preloadBrokenConversion.ts');

    expectRefusal(result, message);
    expect(result.err).toMatch(/The database was not changed/);
    expect(result.err).not.toMatch(/tomatoes|still in the log|other words/);
    expect(checksum(app.file)).toBe(before);
    expect(contents(app.file)).toEqual(original);
    expect(version(app.file)).toBe(0);
    expect(backups(app)).toEqual([]);
  });

  /**
   * A run with a channel the walk recorded as read and one it did not get that far with. Posts 1 to 4
   * are of the first: kept by Jev, dropped, kept with no Jev answer, and one with an empty reason.
   * Posts 5 to 7 are of the second: untouched, dropped, and judged by Jev. Posts 8 and 9 are untouched,
   * of a channel that could not be read and of one that is not listed; only a change by hand leaves those.
   * Posts 10 and 11 are untouched, of channels the gate judged after they were read.
   */
  const WITH_VERDICTS = `
    DELETE FROM run_posts;
    INSERT INTO run_channels (run_id, tg_id, title, depth, status, stats_json) VALUES
      ('run_a', '-1001', 'Read', 0, 'fetched', '{}'), ('run_a', '-1002', 'Cut off', 0, 'queued', '{}'),
      ('run_a', '-1003', 'Not readable', 0, 'failed', '{}'),
      ('run_a', '-1005', 'Gated out', 0, 'gated_out', '{}'), ('run_a', '-1006', 'Expanded', 0, 'expanded', '{}');
    INSERT INTO run_posts (run_id, channel_tg_id, msg_id, date, text, prefilter, prefilter_reason, jev_json) VALUES
      ('run_a', '-1001', 1, 100, 'one', 'keep', NULL, '{"keep":true}'),
      ('run_a', '-1001', 2, 100, 'two', 'drop', 'ad', NULL),
      ('run_a', '-1001', 3, 100, 'three', 'keep', NULL, NULL),
      ('run_a', '-1001', 4, 100, 'four', 'keep', '', NULL),
      ('run_a', '-1002', 5, 100, 'five', 'keep', NULL, NULL),
      ('run_a', '-1002', 6, 100, 'six', 'drop', 'ad', NULL),
      ('run_a', '-1002', 7, 100, 'seven', 'keep', NULL, '{"keep":false}'),
      ('run_a', '-1003', 8, 100, 'eight', 'keep', NULL, NULL),
      ('run_a', '-1004', 9, 100, 'nine', 'keep', NULL, NULL),
      ('run_a', '-1005', 10, 100, 'ten', 'keep', NULL, NULL),
      ('run_a', '-1006', 11, 100, 'eleven', 'keep', NULL, NULL);`;

  it('gives every run a selection with a row for each post it is known to have judged', async () => {
    const app = withV0Database();
    alter(app.file, WITH_VERDICTS);
    const { posts } = contents(app.file);

    const result = await start(app);

    expect(result.code, result.err).toBeNull();
    read(app.file, (d) => {
      expect(storedVerdictPosts(d, 'run_a')).toEqual([1, 2, 3, 4, 6, 7, 10, 11]);
      expect(storedPosts(d)).toEqual(posts);
    });
  });

  it.each([
    ['a verdict is lost', 'DELETE FROM selection_posts WHERE post_id IN (SELECT id FROM collection_posts WHERE msg_id = 2)', /posts: 1 missing.*verdicts: 1 missing/],
    ['the row of a kept post is lost', 'DELETE FROM selection_posts WHERE post_id IN (SELECT id FROM collection_posts WHERE msg_id = 3)', /verdicts: 1 missing, for example post \d+ of run run_a\)/],
    ['a reason of NULL became empty text', "UPDATE selection_posts SET prefilter_reason = '' WHERE prefilter_reason IS NULL", /posts: \d missing.*verdicts: \d missing/],
    ['an empty reason became NULL', "UPDATE selection_posts SET prefilter_reason = NULL WHERE prefilter_reason = ''", /posts: 1 missing.*verdicts: 1 missing/],
    ["Jev's answer is changed", `UPDATE selection_posts SET jev_json = '{"keep": true}' WHERE jev_json = '{"keep":false}'`, /posts: 1 missing.*verdicts: 1 missing/],
    ['an unjudged post got a row', "INSERT INTO selection_posts SELECT 'sel_run_a', id, 'keep', NULL, NULL FROM collection_posts WHERE msg_id = 5", /verdicts: 1 too many/],
    ['a run got no selection', 'UPDATE runs SET selection_id = NULL', /selections: 1 missing, for example run run_a/],
  ])('rolls the conversion back when the comparison finds that %s', async (_name, sql, message) => {
    const app = withV0Database();
    alter(app.file, WITH_VERDICTS);
    fs.writeFileSync(path.join(app.dir, 'break.sql'), sql);
    const before = checksum(app.file);

    const result = await start(app, 'preloadBrokenConversion.ts');

    expectRefusal(result, message);
    expect(checksum(app.file)).toBe(before);
    expect(version(app.file)).toBe(0);
  });

  it.each([
    [
      'a run that is gone',
      `INSERT INTO run_posts (run_id, channel_tg_id, msg_id, date, text) VALUES ('run_gone', '-1001', 9, 1, 'nobody'), ('run_gone', '-1001', 10, 1, 'nobody');
       INSERT INTO run_channels (run_id, tg_id, title, depth, status, stats_json) VALUES ('run_gone', '-1001', 't', 0, 'queued', '{}');
       INSERT INTO run_edges VALUES ('run_gone', '-1001', '-1002');`,
      '2 in run_posts, 1 in run_channels, 1 in run_edges (for example of run run_gone)',
    ],
    [
      'a project that is gone',
      `INSERT INTO runs VALUES ('run_lost', 'prj_gone', 'done', 'done', '{}', NULL, NULL, '2026-01-03', '2026-01-03');
       INSERT INTO run_posts (run_id, channel_tg_id, msg_id, date, text) VALUES ('run_lost', '-1001', 9, 1, 'nobody');
       INSERT INTO run_events (run_id, ts, type, level, message) VALUES ('run_lost', 1, 'log', 'info', 'walked');
       INSERT INTO digests VALUES ('dig_lost', 'prj_gone', 'run_lost', 'nobody', 'nobody', 'nobody', 'nobody', '{}', '{}', '2026-01-03');`,
      '1 in run_posts, 1 in run_events, 1 in runs, 1 in digests (for example of run run_lost)',
    ],
    [
      'a project that is gone, whose only trace is a digest',
      "INSERT INTO digests VALUES ('dig_lost', 'prj_gone', 'run_a', 'nobody', 'nobody', 'nobody', 'nobody', '{}', '{}', '2026-01-03');",
      '1 in digests (for example digest dig_lost). Only digests among them were ever listed, so copy what you want to keep of those first',
    ],
  ])('names the rows of %s, and converts everything else once they are removed as it says', async (_name, sql, rows) => {
    const app = withV0Database();
    // A digest and an event that outlived their run are no such rows.
    alter(
      app.file,
      `PRAGMA foreign_keys = OFF;
       INSERT INTO digests VALUES ('dig_a', 'prj_a', 'run_deleted', 't', 's', 's', '', '{}', '{}', '2026-01-01');
       INSERT INTO run_events (run_id, ts, type, level, message) VALUES ('run_deleted', 1, 'log', 'info', 'walked');`,
    );
    const digests = (file: string) => read(file, storedDigests).map((row) => ({ ...row }));
    const { posts, events } = contents(app.file);
    const kept = digests(app.file);
    alter(app.file, `PRAGMA foreign_keys = OFF; ${sql}`);
    const before = checksum(app.file);

    const refused = await start(app);

    expectRefusal(refused, /belong to a run or a project that does not exist/);
    expect(refused.err).toContain(rows);
    expect(refused.err).not.toMatch(/nobody/);
    expect(checksum(app.file)).toBe(before);
    expect(backups(app)).toEqual([]);

    // The command line tool of SQLite does not follow foreign keys, so nothing else is removed along the way.
    alter(app.file, `PRAGMA foreign_keys = OFF; ${/"(DELETE [^"]+)"/.exec(refused.err)![1]}`);
    const result = await start(app);

    expect(result.code, result.err).toBeNull();
    expect(version(app.file)).toBe(1);
    expect(contents(app.file)).toMatchObject({ posts, events });
    expect(digests(app.file)).toEqual(kept);
  });

  /**
   * Runs of every kind, by how far their digest came: stored (run_done), never written although the
   * filter model ran (run_failed), deleted again with and without verdicts (run_deleted, run_bare),
   * stored just before the process stopped (run_stopped), two digests of one run (run_twice), and two
   * of which the one the run points at was deleted (run_left).
   * run_a never got as far as the filter. Two digests have no run.
   */
  const WITH_DIGESTS = (() => {
    const run = (id: string, digestId: string | null, stats = '{}') =>
      `INSERT INTO runs VALUES ('${id}', 'prj_a', 'done', 'done', '${stats}', NULL, ${digestId ? `'${digestId}'` : 'NULL'}, '2026-01-03', '2026-01-03');`;
    const post = (runId: string, msgId: number, llm: string | null) =>
      `INSERT INTO run_posts (run_id, channel_tg_id, msg_id, date, text, llm_json) VALUES ('${runId}', '-1001', ${msgId}, 100, 'p', ${llm === null ? 'NULL' : `'${llm}'`});`;
    const digest = (id: string, runId: string | null, created = '2026-01-04') =>
      `INSERT INTO digests VALUES ('${id}', 'prj_a', ${runId ? `'${runId}'` : 'NULL'}, 'Kohlrabi ${id}', 'sub', 'sum', '<p>${id}</p>', '{"a": 1}', '{}', '${created}');`;
    return [
      run('run_done', 'dig_done'), post('run_done', 11, '{"keep":true}'), post('run_done', 12, null), digest('dig_done', 'run_done'),
      run('run_failed', null), post('run_failed', 21, '{"keep": false}'),
      run('run_empty', null, '{"llmFilterUsed":true}'),
      run('run_deleted', 'dig_removed'), post('run_deleted', 31, ''),
      run('run_bare', 'dig_removed_too'),
      run('run_stopped', null), digest('dig_stopped', 'run_stopped'),
      run('run_twice', 'dig_old'), post('run_twice', 41, '{"keep":true}'),
      digest('dig_old', 'run_twice'), digest('dig_new', 'run_twice', '2026-01-05'),
      run('run_left', 'dig_removed_first'), post('run_left', 51, '{"keep":true}'), digest('dig_left', 'run_left'),
      digest('dig_orphan', 'run_gone'), digest('dig_norun', null),
    ].join('\n');
  })();

  it('makes an analysis for every digest and filter verdict, and keeps every digest as it was', async () => {
    const app = withV0Database();
    alter(app.file, WITH_DIGESTS);
    const { posts } = contents(app.file);
    const digests = () => read(app.file, (d) => d.prepare('SELECT * FROM digests ORDER BY id').all().map((r) => ({ ...r })));
    const before = digests();

    const result = await start(app);

    expect(result.code, result.err).toBeNull();
    read(app.file, (d) => {
      expect(storedDigests(d)).toEqual(before);
      expect(storedPosts(d)).toEqual(posts);
      // As old as the digest, or else as the run.
      expect(Object.fromEntries(storedAnalyses(d).map((a) => [a.id, [a.selectionId, a.kind, a.status, a.createdAt]]))).toEqual({
        ana_dig_done: ['sel_run_done', 'digest', 'done', '2026-01-04'],
        ana_run_failed: ['sel_run_failed', 'digest', 'unfinished', '2026-01-03'],
        ana_run_empty: ['sel_run_empty', 'digest', 'unfinished', '2026-01-03'],
        ana_run_deleted: ['sel_run_deleted', 'digest', 'digest_deleted', '2026-01-03'],
        ana_run_bare: ['sel_run_bare', 'digest', 'digest_deleted', '2026-01-03'],
        ana_dig_stopped: ['sel_run_stopped', 'digest', 'done', '2026-01-04'],
        ana_dig_old: ['sel_run_twice', 'digest', 'done', '2026-01-04'],
        ana_dig_new: ['sel_run_twice', 'digest', 'done', '2026-01-05'],
        ana_run_left: ['sel_run_left', 'digest', 'digest_deleted', '2026-01-03'],
        ana_dig_left: ['sel_run_left', 'digest', 'done', '2026-01-04'],
      });
      expect(storedPointers(d)).toEqual({
        runs: {
          run_a: null,
          run_bare: 'ana_run_bare',
          run_deleted: 'ana_run_deleted',
          run_done: 'ana_dig_done',
          run_empty: 'ana_run_empty',
          run_failed: 'ana_run_failed',
          run_left: 'ana_run_left',
          run_stopped: 'ana_dig_stopped',
          run_twice: 'ana_dig_old',
        },
        digests: {
          dig_done: 'ana_dig_done',
          dig_left: 'ana_dig_left',
          dig_new: 'ana_dig_new',
          dig_norun: null,
          dig_old: 'ana_dig_old',
          dig_orphan: null,
          dig_stopped: 'ana_dig_stopped',
        },
      });
      expect(storedFilterVerdicts(d)).toEqual([
        ['ana_dig_done', 11, '{"keep":true}'],
        ['ana_dig_old', 41, '{"keep":true}'],
        ['ana_run_deleted', 31, ''],
        ['ana_run_failed', 21, '{"keep": false}'],
        ['ana_run_left', 51, '{"keep":true}'],
      ]);
    });
  });

  it.each([
    ['a filter verdict is lost', "DELETE FROM filter_verdicts WHERE analysis_id = 'ana_dig_done'", /posts: 1 missing.*filter verdicts: 1 missing, for example post \d+ of run run_done/],
    ['a filter verdict is changed', `UPDATE filter_verdicts SET llm_json = '{"keep":false}' WHERE analysis_id = 'ana_run_failed'`, /filter verdicts: 1 missing.*1 too many/],
    ['a post without a verdict got an empty one', "INSERT INTO filter_verdicts SELECT 'ana_dig_done', id, '' FROM collection_posts WHERE msg_id = 12", /posts: 1 missing.*filter verdicts: 1 too many/],
    ['a digest is lost', "DELETE FROM digests WHERE id = 'dig_norun'", /digests: 1 missing, for example digest dig_norun/],
    ['a digest differs by one byte', "UPDATE digests SET html = html || ' ' WHERE id = 'dig_done'", /digests: 1 missing, for example digest dig_done.*digests: 1 too many/],
    ['a digest lost its analysis', "UPDATE digests SET analysis_id = NULL WHERE id = 'dig_done'", /analyses of digests: 1 missing/],
    ['a digest of no run got one', "UPDATE digests SET analysis_id = 'ana_run_bare' WHERE id = 'dig_norun'", /analyses of digests: 1 missing/],
    ['an analysis has another status', "UPDATE analyses SET status = 'done' WHERE id = 'ana_run_bare'", /analyses: 1 missing, for example ana_run_bare of run run_bare/],
    ['a run lost its analysis', "UPDATE runs SET analysis_id = NULL WHERE id = 'run_bare'", /analyses of runs: 1 missing, for example run run_bare/],
  ])('rolls the conversion back when the comparison finds that %s', async (_name, sql, message) => {
    const app = withV0Database();
    alter(app.file, WITH_DIGESTS);
    fs.writeFileSync(path.join(app.dir, 'break.sql'), sql);
    const before = checksum(app.file);

    const result = await start(app, 'preloadBrokenConversion.ts');

    expectRefusal(result, message);
    expect(result.err).not.toMatch(/Kohlrabi/);
    expect(checksum(app.file)).toBe(before);
    expect(version(app.file)).toBe(0);
  });

  it('does not drop a column that it has not copied', async () => {
    const app = withV0Database();
    alter(app.file, "ALTER TABLE run_posts ADD COLUMN note TEXT; UPDATE run_posts SET note = 'my own'");
    const before = checksum(app.file);

    expectRefusal(await start(app), /no such column: note/);

    expect(checksum(app.file)).toBe(before);
  });

  it('refuses a conversion that leaves a reference to nothing that was not there before', async () => {
    const app = withV0Database();
    fs.writeFileSync(path.join(app.dir, 'break.sql'), "PRAGMA foreign_keys = OFF; CREATE TABLE added (project REFERENCES projects(id)); INSERT INTO added VALUES ('prj_gone')");
    expectRefusal(await start(app, 'preloadBrokenConversion.ts'), /reference/);
    expect(version(app.file)).toBe(0);
  });

  it('converts a database that already had a reference to nothing', async () => {
    const app = withV0Database();
    // An event of a run that is gone is a reference to nothing that stays.
    alter(app.file, "PRAGMA foreign_keys = OFF; INSERT INTO run_events (run_id, ts, type, level, message) VALUES ('run_deleted', 1, 'log', 'info', 'walked')");
    const result = await start(app);
    expect(result.code, result.err).toBeNull();
    expect(version(app.file)).toBe(1);
  });

  it('gives every run a collection and keeps each post\'s number', async () => {
    const app = withV0Database();
    alter(app.file, "INSERT INTO runs VALUES ('run_empty', 'prj_a', 'failed', 'failed', '{}', NULL, NULL, '2026-01-03', '2026-01-03')");
    expect((await start(app)).code).toBeNull();
    read(app.file, (d) => {
      const rows = d
        .prepare('SELECT r.id, c.project_id, c.created_at FROM runs r JOIN collections c ON c.id = r.collection_id ORDER BY r.id')
        .all();
      expect(rows.map((r) => ({ ...r }))).toEqual([
        { id: 'run_a', project_id: 'prj_a', created_at: '2026-01-02' },
        { id: 'run_empty', project_id: 'prj_a', created_at: '2026-01-03' },
      ]);
      expect(storedPosts(d).map((p) => p.rowid)).toEqual([2]);
      d.exec("INSERT INTO collection_posts (collection_id, channel_tg_id, msg_id, date, text) VALUES ('col_run_a', '-1001', 3, 300, 'new')");
      expect(storedPosts(d).map((p) => p.rowid)).toEqual([2, 3]);
      expect(d.prepare("SELECT name FROM sqlite_schema WHERE name LIKE 'run\\_%' ESCAPE '\\' AND type = 'table' ORDER BY name").all().map((t) => t.name)).toEqual([
        // Empty but for the guard for old versions.
        'run_channels', 'run_edges', 'run_events', 'run_posts',
      ]);
    });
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
    expect(result.out).toContain(`together with ${realPath}-wal and ${realPath}-shm if they are there, copy the backup to ${realPath}`);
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

describe.concurrent('versions up to 0.3.x', slow, () => {
  const converted = async () => {
    const app = withV0Database();
    expect((await start(app)).code).toBeNull();
    return app;
  };
  const fresh = async () => {
    const app = install();
    expect((await start(app)).code).toBeNull();
    return app;
  };

  it.each([
    ['a converted database', converted],
    ['a new database', fresh],
  ])('stop at their start on %s with a message, and change nothing', async (_name, make) => {
    const app = await make();
    const before = checksum(app.file);
    const schema = () => read(app.file, (d) => d.prepare('SELECT * FROM sqlite_schema ORDER BY name').all());
    const shape = schema();

    const result = startOf031(app.file);

    expect(result.code).not.toBe(0);
    expect(result.err).toContain(MESSAGE);
    expect(checksum(app.file)).toBe(before);
    expect(schema()).toEqual(shape);
  });

  it('work again after going back as the console says, and the converted database can be put back', async () => {
    const app = await converted();
    const dir = path.dirname(app.file);
    // Changed by a process that ends without closing, so that the change is only in the -wal file.
    const change = `new (require('node:sqlite').DatabaseSync)(${JSON.stringify(app.file)}).exec("INSERT INTO settings VALUES ('made', 'later')")`;
    spawnSync(process.execPath, ['-e', `${change}; process.kill(process.pid, 'SIGKILL')`]);
    const settings = () => read(app.file, (d) => d.prepare('SELECT * FROM settings').all());
    expect(settings()).toEqual([{ key: 'made', value: 'later' }]);
    const original = contents(app.file);
    const [backupName] = backups(app);
    const moveDatabase = (from: string, to: string) => {
      fs.mkdirSync(to, { recursive: true });
      for (const name of fs.readdirSync(from).filter((n) => n.startsWith('digestgram.sqlite'))) {
        fs.renameSync(path.join(from, name), path.join(to, name));
      }
    };

    moveDatabase(dir, path.join(dir, 'converted'));
    fs.copyFileSync(path.join(dir, backupName!), app.file);
    expect(startOf031(app.file)).toEqual({ code: 0, err: '' });

    moveDatabase(dir, path.join(dir, 'old'));
    moveDatabase(path.join(dir, 'converted'), dir);
    const result = await start(app);
    expect(result.code, result.err).toBeNull();
    expect(result.out).not.toMatch(/convert|backup/i);
    expect(contents(app.file)).toEqual(original);
    expect(settings()).toEqual([{ key: 'made', value: 'later' }]);
  });

  it.each([
    ['a converted database', converted],
    ['a new database', fresh],
  ])('leave checking, compacting and backing up of %s working', async (_name, make) => {
    const app = await make();
    const d = new DatabaseSync(app.file);
    const copy = path.join(app.dir, 'vacuumed.sqlite');
    const saved = path.join(app.dir, 'saved.sqlite');

    expect(d.prepare('PRAGMA integrity_check').all().map((r) => r.integrity_check)).toEqual(['ok']);
    expect(d.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    d.exec('VACUUM');
    d.prepare('VACUUM INTO ?').run(copy);
    await backup(d, saved);
    d.close();

    // Both copies are still guarded.
    for (const file of [app.file, copy, saved]) expect(startOf031(file).err).toContain(MESSAGE);
  });

  it('do not get in the way of a later conversion that fails: the database reads like its backup', async () => {
    const app = await converted();
    const before = checksum(app.file);

    const result = await start(app, 'preloadNextConversionFails.ts');

    expectRefusal(result, /failed: the next conversion failed\. The database was not changed.*no backup is needed/);
    expect(checksum(app.file)).toBe(before);
    expect(backups(app)).toHaveLength(1);
  });
});
