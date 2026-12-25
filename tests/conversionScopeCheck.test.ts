import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { conversionComments } from '../src/server/conversionComments.js';
import { conversionTo3 } from '../src/server/conversionTo3.js';
import { openUpToDate } from '../src/server/upgrade.js';
import { buildFrozenDb, FROZEN_050_SQL, FROZEN_SQL } from './helpers/frozenDb.js';

/** The conversion that brings the scope check (#145), from the version before it. */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-scope-conversion-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const NEW_TABLES = ['scope_check_posts', 'scope_checks', 'selection_made_for'];

function frozen(name: string, sqlFile: string): string {
  const home = path.join(dir, name);
  fs.mkdirSync(home, { recursive: true });
  const built = buildFrozenDb(home, sqlFile);
  built.close();
  return built.file;
}

/** A database of the version before, with a run that fetched comments. */
function versionFour(name: string): string {
  const file = frozen(name, FROZEN_050_SQL);
  const d = new DatabaseSync(file);
  conversionTo3.apply(d);
  d.exec('PRAGMA foreign_keys = OFF');
  conversionComments.apply(d);
  d.exec('PRAGMA user_version = 4');
  d.exec(`INSERT INTO runs (id, project_id, status, phase, stats_json, created_at, updated_at, kind)
          SELECT 'run_comments', id, 'done', 'done', '{}', '2026-01-01', '2026-01-01', 'comments' FROM projects LIMIT 1`);
  d.close();
  return file;
}

function look<T>(file: string, query: (d: DatabaseSync) => T): T {
  const d = new DatabaseSync(file, { readOnly: true });
  try {
    return query(d);
  } finally {
    d.close();
  }
}

const tables = (d: DatabaseSync) =>
  d.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'run_posts' ORDER BY name").all().map((r) => r.name as string);
const rowsOf = (d: DatabaseSync, names: string[]) => Object.fromEntries(names.map((t) => [t, d.prepare(`SELECT * FROM ${t}`).all()]));
const shape = (d: DatabaseSync) => d.prepare('SELECT type, name, sql FROM sqlite_schema ORDER BY type, name').all();

describe('the conversion that brings the scope check', () => {
  it('changes no row of a database of the version before, after one backup', () => {
    const file = versionFour('rows');
    const names = look(file, tables);
    const before = look(file, (d) => rowsOf(d, names));
    openUpToDate(file).close();
    expect(look(file, (d) => rowsOf(d, names))).toEqual(before);
    expect(look(file, tables)).toEqual(expect.arrayContaining(NEW_TABLES));
    expect(look(file, (d) => d.prepare('PRAGMA user_version').get()!.user_version)).toBe(5);
    expect(fs.readdirSync(path.dirname(file)).filter((f) => f.includes('.backup'))).toHaveLength(1);
  });

  it('gives a database of every release the shape of a new one, and lets a run be a scope check', () => {
    const shapeOf = (file: string) => {
      const d = openUpToDate(file);
      try {
        d.exec("INSERT INTO projects (id, name, brief_json, seeds_json, settings_json, created_at, updated_at) VALUES ('p', 'p', '{}', '[]', '{}', '', '')");
        d.exec("INSERT INTO runs (id, project_id, status, phase, stats_json, created_at, updated_at, kind) VALUES ('r', 'p', 'done', 'done', '{}', '', '', 'scope_check')");
        return shape(d);
      } finally {
        d.close();
      }
    };
    const fresh = shapeOf(path.join(dir, 'fresh', 'db.sqlite'));
    expect(shapeOf(versionFour('shape-4'))).toEqual(fresh);
    expect(shapeOf(frozen('shape-031', FROZEN_SQL))).toEqual(fresh);
    expect(shapeOf(frozen('shape-050', FROZEN_050_SQL))).toEqual(fresh);
  });
});
