import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { openUpToDate } from '../src/server/upgrade.js';
import { conversions } from '../src/server/conversions.js';
import { nodeArgs, stopProcess } from './helpers/serverProcess.js';
import { buildFrozenDb, FROZEN_040_SQL, FROZEN_050_SQL, FROZEN_060_SQL, FROZEN_070_SQL, FROZEN_080_SQL, FROZEN_SQL } from './helpers/frozenDb.js';

/** The conversion that brings combining collections (#159), from the version before it. */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-combine-conversion-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const NEW_TABLES = ['collection_parts', 'merged_posts', 'part_channels', 'part_edges', 'post_origins'];

function frozen(name: string, sqlFile: string): string {
  const home = path.join(dir, name);
  fs.mkdirSync(home, { recursive: true });
  const built = buildFrozenDb(home, sqlFile);
  built.close();
  return built.file;
}

function look<T>(file: string, query: (d: DatabaseSync) => T): T {
  const d = new DatabaseSync(file, { readOnly: true });
  try {
    return query(d);
  } finally {
    d.close();
  }
}

const version = (file: string) => look(file, (d) => Number(d.prepare('PRAGMA user_version').get()!.user_version));
const tables = (d: DatabaseSync) =>
  d.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'run_posts' ORDER BY name").all().map((r) => r.name as string);
const rowsOf = (d: DatabaseSync, names: string[]) => Object.fromEntries(names.map((t) => [t, d.prepare(`SELECT * FROM ${t}`).all()]));
const shape = (d: DatabaseSync) => d.prepare('SELECT type, name, sql FROM sqlite_schema ORDER BY type, name').all();

const checks = (d: DatabaseSync) => [
  d.prepare('PRAGMA integrity_check').all().map((r) => r.integrity_check),
  d.prepare('PRAGMA foreign_key_check').all(),
];
const backupsOf = (file: string) => fs.readdirSync(path.dirname(file)).filter((f) => f.includes('.backup'));

const RELEASES = [
  ['0.3.1', FROZEN_SQL],
  ['0.4.0', FROZEN_040_SQL],
  ['0.5.0', FROZEN_050_SQL],
  ['0.6.0', FROZEN_060_SQL],
  ['0.7.0', FROZEN_070_SQL],
  ['0.8.0', FROZEN_080_SQL],
] as const;

describe('the conversion that brings combining', () => {
  it.each(RELEASES)('converts a database of %s with one backup, keeps every row and leaves it alone afterwards', (name, sql) => {
    const file = frozen(`to-6-${name}`, sql);
    const names = look(file, tables);
    openUpToDate(file).close();
    expect(version(file)).toBe(conversions.length);
    expect(conversions.length).toBe(6);
    for (const t of NEW_TABLES) expect(look(file, (d) => d.prepare(`SELECT count(*) AS n FROM ${t}`).get()!.n), t).toBe(0);
    expect(look(file, tables)).toEqual(expect.arrayContaining(names.filter((t) => t === 'runs' || t === 'collections')));
    const backups = () => fs.readdirSync(path.dirname(file)).filter((f) => f.includes('.backup'));
    expect(backups()).toHaveLength(1);
    expect(look(file, checks)).toEqual([['ok'], []]);
    const after = look(file, (d) => ({ shape: shape(d), rows: rowsOf(d, tables(d)) }));
    openUpToDate(file).close();
    expect(look(file, (d) => ({ shape: shape(d), rows: rowsOf(d, tables(d)) }))).toEqual(after);
    expect(backups()).toHaveLength(1);
  });

  it('changes no row of a database of 0.7.0', () => {
    const file = frozen('rows', FROZEN_070_SQL);
    const names = look(file, tables);
    const before = look(file, (d) => rowsOf(d, names));
    openUpToDate(file).close();
    expect(look(file, (d) => rowsOf(d, names))).toEqual(before);
  });

  it('changes no row of a database of 0.8.0, with what its checks and a person said in it', () => {
    const file = frozen('checked', FROZEN_080_SQL);
    const names = look(file, tables);
    const before = look(file, (d) => rowsOf(d, names));
    // The fixture isn't empty of any of it.
    for (const t of ['scope_checks', 'scope_check_posts', 'checks_of_runs', 'selection_made_for']) expect(before[t]!.length, t).toBeGreaterThan(0);
    expect(before.scope_check_posts!.filter((r) => r.judged !== null)).toHaveLength(2);
    expect(version(file)).toBe(5);
    openUpToDate(file).close();
    expect(look(file, (d) => rowsOf(d, names))).toEqual(before);
    expect(backupsOf(file)).toEqual([expect.stringMatching(/\.v5-\d{8}T\d{6}Z\.backup\.sqlite$/)]);
  });

  it('lets a run merge, keeps the other kinds, and gives every release the shape of a new database', () => {
    const shapeOf = (file: string) => {
      const d = openUpToDate(file);
      try {
        d.exec("INSERT INTO projects (id, name, brief_json, seeds_json, settings_json, created_at, updated_at) VALUES ('p', 'p', '{}', '[]', '{}', '', '')");
        for (const [i, kind] of ['walk', 'selection', 'digest', 'comments', 'question', 'trial', 'scope_check', 'merge'].entries()) {
          d.exec(`INSERT INTO runs (id, project_id, status, phase, stats_json, created_at, updated_at, kind) VALUES ('r${i}', 'p', 'done', 'done', '{}', '', '', '${kind}')`);
        }
        return shape(d);
      } finally {
        d.close();
      }
    };
    const fresh = shapeOf(path.join(dir, 'fresh', 'db.sqlite'));
    for (const [name, sql] of RELEASES) expect(shapeOf(frozen(`shape-${name}`, sql)), name).toEqual(fresh);
  });
});

describe('a conversion that is killed in the middle', () => {
  it('leaves the database as it was, and the next start converts it', { timeout: 60_000 }, async () => {
    const file = frozen('killed', FROZEN_080_SQL);
    const home = path.dirname(file);
    const before = look(file, (d) => ({ shape: shape(d), rows: rowsOf(d, tables(d)) }));
    const config = path.join(home, 'config.yaml');
    fs.writeFileSync(config, JSON.stringify({ server: { port: 0 }, storage: { dbPath: file, sessionPath: path.join(home, 'none.session') } }));
    const mark = path.join(home, 'mark');
    const child = spawn(process.execPath, nodeArgs('src/server/main.ts', ['preloadHangingConversion.ts']), {
      cwd: home,
      env: { PATH: process.env.PATH, HOME: home, CONFIG_PATH: config, HANG_MARK: mark },
    });
    try {
      while (!fs.existsSync(mark)) {
        if (child.exitCode !== null) throw new Error('The server ended before the conversion.');
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    } finally {
      await stopProcess(child);
    }
    // Opening to write lets SQLite take back what was not committed, as the next start does.
    const d = new DatabaseSync(file);
    try {
      expect(d.prepare('PRAGMA user_version').get()!.user_version).toBe(5);
      expect({ shape: shape(d), rows: rowsOf(d, tables(d)) }).toEqual(before);
    } finally {
      d.close();
    }
    openUpToDate(file).close();
    expect(version(file)).toBe(6);
    expect(look(file, checks)).toEqual([['ok'], []]);
  });
});
