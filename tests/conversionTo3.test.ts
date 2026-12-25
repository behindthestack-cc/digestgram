import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { conversionTo3 } from '../src/server/conversionTo3.js';
import { openUpToDate } from '../src/server/upgrade.js';
import { buildFrozenDb, FROZEN_040_SQL, FROZEN_050_SQL, FROZEN_SQL } from './helpers/frozenDb.js';
import { nodeArgs, stopProcess } from './helpers/serverProcess.js';

/** The conversion of a database to version 3 (#104), from each version a release has left. */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-v3-'));
const children: ChildProcess[] = [];
afterAll(async () => {
  await Promise.all(children.map((child) => stopProcess(child)));
  fs.rmSync(dir, { recursive: true, force: true });
});

/** A data directory of its own, with the frozen database that `sqlFile` holds, as a stopped server leaves it. */
function install(name: string, sqlFile?: string) {
  const home = path.join(dir, name);
  const data = path.join(home, 'data');
  fs.mkdirSync(data, { recursive: true });
  const file = path.join(data, 'digestgram.sqlite');
  if (sqlFile) {
    const built = buildFrozenDb(home, sqlFile);
    built.close();
    fs.renameSync(built.file, file);
  }
  const config = path.join(home, 'config.yaml');
  fs.writeFileSync(
    config,
    JSON.stringify({ server: { port: 0 }, storage: { dbPath: file, sessionPath: path.join(data, 'telegram.session') } }),
  );
  return { home, file, config };
}

/** Starts the real server until it listens or ends, and stops it. */
async function start(app: ReturnType<typeof install>, preload?: string) {
  const child = spawn(process.execPath, nodeArgs('src/server/main.ts', preload ? [preload] : []), {
    cwd: app.home,
    env: { PATH: process.env.PATH, HOME: app.home, CONFIG_PATH: app.config },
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
  await stopProcess(child);
  return { code, out, err };
}

/** Looks at a database that no server has open, without writing to it. */
function look<T>(file: string, query: (d: DatabaseSync) => T): T {
  const d = new DatabaseSync(file, { readOnly: true });
  try {
    return query(d);
  } finally {
    d.close();
  }
}

/** The tables of a database, each with its columns. */
const columnsOf = (d: DatabaseSync): [table: string, columns: string[]][] =>
  d.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'run_posts' ORDER BY name").all()
    .map(({ name }) => [name as string, d.prepare('SELECT name FROM pragma_table_info(?)').all(name as string).map((c) => c.name as string)]);

/** Every row of these tables, with these columns. */
const rowsOf = (columns: ReturnType<typeof columnsOf>) => (d: DatabaseSync) =>
  Object.fromEntries(columns.map(([table, names]) => [table, d.prepare(`SELECT ${names.join(', ')} FROM ${table}`).all()]));

const shape = (d: DatabaseSync) => d.prepare('SELECT type, name, sql FROM sqlite_schema ORDER BY type, name').all();

const version = (file: string) => look(file, (d) => d.prepare('PRAGMA user_version').get()!.user_version);
const backupsOf = (file: string) => fs.readdirSync(path.dirname(file)).filter((name) => name.includes('.backup'));

const RELEASES: [name: string, version: number, sqlFile: string][] = [
  ['0.3.1', 0, FROZEN_SQL],
  ['0.4.0', 1, FROZEN_040_SQL],
  ['0.5.0', 2, FROZEN_050_SQL],
];

describe('the conversion to version 3', { timeout: 90_000 }, () => {
  it.each(RELEASES)('converts a database of %s once, after one backup', async (name, from, sqlFile) => {
    const app = install(`from-${name}`, sqlFile);
    // Every table and column that the old database had, apart from the unused ones of the old guard.
    const rows = rowsOf(look(app.file, columnsOf));
    const original = look(app.file, rows);

    const first = await start(app);

    expect(first.code, first.err).toBeNull();
    expect(first.out).toContain(`Converting the database at ${app.file} from version ${from} to 6.`);
    const [backup, ...more] = backupsOf(app.file);
    expect(more).toEqual([]);
    expect(backup).toMatch(new RegExp(`^digestgram\\.v${from}-\\d{8}T\\d{6}Z\\.backup\\.sqlite$`));
    expect(look(path.join(path.dirname(app.file), backup!), rows)).toEqual(original);
    expect(version(app.file)).toBe(6);

    expect(look(app.file, (d) => d.prepare('SELECT count(*) AS n FROM findings').get()!.n)).toBe(0);
    expect(look(app.file, (d) => d.prepare('SELECT count(*) AS n FROM analysis_parts').get()!.n)).toBe(0);

    const second = await start(app);
    expect(second.code, second.err).toBeNull();
    expect(second.out).not.toContain('Converting');
    expect(backupsOf(app.file)).toEqual([backup]);
  });

  // Without a server's start, which ends the runs that a stopped server left. Version 0 is made into
  // other tables, so what it had is compared by the tests of its own conversion.
  it.each(RELEASES.filter(([, from]) => from > 0))('changes no row of a database of %s', (name, _from, sqlFile) => {
    const { file } = install(`rows-${name}`, sqlFile);
    const rows = rowsOf(look(file, columnsOf));
    const original = look(file, rows);
    openUpToDate(file).close();
    expect(version(file)).toBe(6);
    expect(look(file, rows)).toEqual(original);
  });

  it.each([
    ['lost', 'DELETE FROM runs_remade WHERE rowid = 3'],
    ['changed', "UPDATE runs_remade SET stats_json = '{}' WHERE rowid = 3"],
    ['moved to another place', 'UPDATE runs_remade SET rowid = 9999 WHERE rowid = 3'],
    ['made up', "INSERT INTO runs_remade SELECT 'run_new', project_id, status, phase, stats_json, error, digest_id, created_at, updated_at, collection_id, selection_id, analysis_id, kind, from_selection_id FROM runs LIMIT 1"],
  ])('stops when a run is %s', (what, harm) => {
    const { file } = install(`harm-${what}`, FROZEN_050_SQL);
    const d = new DatabaseSync(file);
    const harmed = {
      prepare: (sql: string) => d.prepare(sql),
      exec: (sql: string) => {
        d.exec(sql);
        if (sql.startsWith('INSERT INTO runs_remade')) d.exec(harm);
      },
    };
    try {
      expect(() => conversionTo3.apply(harmed as unknown as DatabaseSync)).toThrow('the converted data is not the data that was there (runs)');
    } finally {
      d.close();
    }
  });

  it('keeps every digest byte for byte', async () => {
    for (const [name, , sqlFile] of RELEASES) {
      const app = install(`digests-${name}`, sqlFile);
      const digests = (d: DatabaseSync) => d.prepare('SELECT id, html, doc_json, meta_json FROM digests ORDER BY id').all();
      const before = look(app.file, digests);
      expect(before.length).toBeGreaterThan(0);
      expect((await start(app)).code).toBeNull();
      expect(look(app.file, digests), name).toEqual(before);
    }
  });

  it('gives a database of every release the shape of a new one, and lets a run be a question', () => {
    const shapeOf = (name: string, sqlFile?: string) => {
      const d = openUpToDate(install(name, sqlFile).file);
      try {
        d.exec("INSERT INTO projects (id, name, brief_json, seeds_json, settings_json, created_at, updated_at) VALUES ('p', 'p', '{}', '[]', '{}', '', '')");
        d.exec("INSERT INTO runs (id, project_id, status, phase, stats_json, created_at, updated_at, kind) VALUES ('r', 'p', 'done', 'done', '{}', '', '', 'question')");
        expect(d.prepare('PRAGMA foreign_key_check(runs)').all()).toEqual([]);
        return shape(d);
      } finally {
        d.close();
      }
    };
    const fresh = shapeOf('fresh');
    for (const [name, , sqlFile] of RELEASES) expect(shapeOf(`shape-${name}`, sqlFile), name).toEqual(fresh);
  });
});
