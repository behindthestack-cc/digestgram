import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { conversionComments } from '../src/server/conversionComments.js';
import { conversionTo3 } from '../src/server/conversionTo3.js';
import { openUpToDate } from '../src/server/upgrade.js';
import { buildFrozenDb, FROZEN_040_SQL, FROZEN_050_SQL, FROZEN_060_SQL, FROZEN_070_SQL, FROZEN_SQL } from './helpers/frozenDb.js';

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
    expect(look(file, (d) => d.prepare('PRAGMA user_version').get()!.user_version)).toBe(6);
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
    expect(shapeOf(frozen('shape-040', FROZEN_040_SQL))).toEqual(fresh);
    expect(shapeOf(frozen('shape-060', FROZEN_060_SQL))).toEqual(fresh);
    expect(shapeOf(frozen('shape-070', FROZEN_070_SQL))).toEqual(fresh);
  });

  it('keeps everything that 0.7.0 stored, the comments among it, and a second start changes nothing', () => {
    const file = frozen('stored-0.7.0', FROZEN_070_SQL);
    expect(look(file, (d) => d.prepare('PRAGMA user_version').get()!.user_version)).toBe(4);
    const names = look(file, tables);
    const before = look(file, (d) => rowsOf(d, names));
    // What a user of 0.7.0 can have of comments: the fixture isn't empty of any of it.
    for (const one of [
      'comment_sets',
      'comments',
      'commenters',
      'comment_posts',
      'comment_questions',
      "comment_answers WHERE question = 'stance'",
      'findings WHERE comment_msg_id IS NOT NULL',
      'findings WHERE excluded = 1',
      "analyses WHERE json_extract(snapshot, '$.comments.only') IS NOT NULL",
      "trials WHERE json_extract(snapshot, '$.comments') IS NOT NULL",
    ]) expect(look(file, (d) => Number(d.prepare(`SELECT count(*) AS n FROM ${one}`).get()!.n)), one).toBeGreaterThan(0);
    openUpToDate(file).close();
    expect(look(file, (d) => d.prepare('PRAGMA user_version').get()!.user_version)).toBe(6);
    expect(look(file, (d) => rowsOf(d, names))).toEqual(before);
    for (const t of NEW_TABLES) expect(look(file, (d) => d.prepare(`SELECT count(*) AS n FROM ${t}`).get()!.n), t).toBe(0);
    const backups = () => fs.readdirSync(path.dirname(file)).filter((f) => f.includes('.backup'));
    expect(backups()).toEqual([expect.stringMatching(/\.v4-\d{8}T\d{6}Z\.backup\.sqlite$/)]);

    const after = look(file, (d) => ({ shape: shape(d), rows: rowsOf(d, tables(d)) }));
    openUpToDate(file).close();
    expect(look(file, (d) => ({ shape: shape(d), rows: rowsOf(d, tables(d)) }))).toEqual(after);
    expect(backups()).toHaveLength(1);
  });

  it.each([
    ['0.3.1', FROZEN_SQL],
    ['0.4.0', FROZEN_040_SQL],
    ['0.5.0', FROZEN_050_SQL],
    ['0.6.0', FROZEN_060_SQL],
  ])('brings a database of %s to the newest version and leaves it alone at the next start', (name, sql) => {
    const file = frozen(`to-5-${name}`, sql);
    openUpToDate(file).close();
    const after = look(file, (d) => ({ version: d.prepare('PRAGMA user_version').get()!.user_version, shape: shape(d), rows: rowsOf(d, tables(d)) }));
    expect(after.version).toBe(6);
    openUpToDate(file).close();
    expect(look(file, (d) => ({ version: d.prepare('PRAGMA user_version').get()!.user_version, shape: shape(d), rows: rowsOf(d, tables(d)) }))).toEqual(after);
  });
});
