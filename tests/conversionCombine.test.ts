import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { openUpToDate } from '../src/server/upgrade.js';
import { conversions } from '../src/server/conversions.js';
import { buildFrozenDb, FROZEN_040_SQL, FROZEN_050_SQL, FROZEN_060_SQL, FROZEN_070_SQL, FROZEN_SQL } from './helpers/frozenDb.js';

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

const RELEASES = [
  ['0.3.1', FROZEN_SQL],
  ['0.4.0', FROZEN_040_SQL],
  ['0.5.0', FROZEN_050_SQL],
  ['0.6.0', FROZEN_060_SQL],
  ['0.7.0', FROZEN_070_SQL],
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
