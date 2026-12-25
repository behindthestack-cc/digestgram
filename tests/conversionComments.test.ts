import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { conversionComments } from '../src/server/conversionComments.js';
import { conversionTo3 } from '../src/server/conversionTo3.js';
import { openUpToDate } from '../src/server/upgrade.js';
import { buildFrozenDb, FROZEN_040_SQL, FROZEN_050_SQL, FROZEN_060_SQL, FROZEN_SQL } from './helpers/frozenDb.js';

/** The conversion that brings the comments (#119), from each version before it. */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-comments-conversion-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const NEW_TABLES = ['collection_keys', 'comment_answers', 'comment_posts', 'comment_questions', 'comment_sets', 'commenters', 'comments'];

function frozen(name: string, sqlFile: string): string {
  const home = path.join(dir, name);
  fs.mkdirSync(home, { recursive: true });
  const built = buildFrozenDb(home, sqlFile);
  built.close();
  return built.file;
}

/** The database of version 3 as today's code makes it, with a question and what it found. */
function versionThree(name: string): string {
  const file = frozen(name, FROZEN_050_SQL);
  const d = new DatabaseSync(file);
  conversionTo3.apply(d);
  d.exec('PRAGMA user_version = 3');
  d.exec(`UPDATE analyses SET answer = '{"text":"x"}' WHERE rowid = 1`);
  d.exec(`INSERT INTO runs (id, project_id, status, phase, stats_json, created_at, updated_at, kind)
          SELECT 'run_question', id, 'done', 'done', '{}', '2026-01-01', '2026-01-01', 'question' FROM projects LIMIT 1`);
  d.exec(`INSERT INTO analysis_parts (analysis_id, number, posts, state) SELECT id, 1, 3, 'read' FROM analyses LIMIT 1`);
  d.exec(`INSERT INTO findings (analysis_id, part, position, post_id, quote, quote_start, quote_end, translation, verified, values_json, number, excluded)
          SELECT a.id, 1, 0, p.id, 'a quote', 0, 7, 'a translation', 1, '[]', 1, 1 FROM analyses a, collection_posts p LIMIT 1`);
  d.close();
  return file;
}

const tables = (d: DatabaseSync) =>
  d.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'run_posts' ORDER BY name").all()
    .map((r) => r.name as string);
const columnsOf = (d: DatabaseSync) =>
  tables(d).map((t) => [t, d.prepare('SELECT name FROM pragma_table_info(?)').all(t).map((c) => c.name as string)] as const);
const rowsOf = (d: DatabaseSync, columns: ReturnType<typeof columnsOf>) =>
  Object.fromEntries(columns.map(([t, names]) => [t, d.prepare(`SELECT ${names.join(', ')} FROM ${t}`).all()]));
const shape = (d: DatabaseSync) => d.prepare('SELECT type, name, sql FROM sqlite_schema ORDER BY type, name').all();

function look<T>(file: string, query: (d: DatabaseSync) => T): T {
  const d = new DatabaseSync(file, { readOnly: true });
  try {
    return query(d);
  } finally {
    d.close();
  }
}

const SOURCES: [string, (name: string) => string][] = [
  ['0.4.0', (name) => frozen(name, FROZEN_040_SQL)],
  ['0.5.0', (name) => frozen(name, FROZEN_050_SQL)],
  ['version 3', versionThree],
  ['0.6.0', (name) => frozen(name, FROZEN_060_SQL)],
];

describe('the conversion that brings the comments', () => {
  it.each(SOURCES)('changes no row of a database of %s, after one backup', (name, make) => {
    const file = make(`rows-${name}`);
    // What the database holds before, without the tables that the conversion to version 1 replaces.
    const columns = look(file, columnsOf).filter(([t]) => !['run_channels', 'run_edges'].includes(t));
    const before = look(file, (d) => rowsOf(d, columns));
    openUpToDate(file).close();
    const after = look(file, (d) => rowsOf(d, columns));
    expect(after).toEqual(before);
    expect(look(file, (d) => tables(d))).toEqual(expect.arrayContaining(NEW_TABLES));
    for (const t of NEW_TABLES) expect(look(file, (d) => d.prepare(`SELECT count(*) AS n FROM ${t}`).get()!.n)).toBe(0);
    expect(fs.readdirSync(path.dirname(file)).filter((f) => f.includes('.backup'))).toHaveLength(1);
    expect(look(file, (d) => d.prepare('PRAGMA foreign_key_check').all())).toEqual(
      look(make(`fk-${name}`), (d) => d.prepare('PRAGMA foreign_key_check').all()),
    );
  });

  it('takes what 0.6.0 stored of questions, trials, digests, prompts and names, with its backup named after version 3', () => {
    const file = frozen('stored-0.6.0', FROZEN_060_SQL);
    const count = (table: string) => look(file, (d) => Number(d.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n));
    expect(look(file, (d) => d.prepare('PRAGMA user_version').get()!.user_version)).toBe(3);
    const TABLES = ['analyses', 'findings', 'trials', 'digests', 'prompts', 'selections'];
    const stored = TABLES.map(count);
    expect(stored.every((n) => n > 0)).toBe(true);
    // One of each thing that a user of 0.6.0 can have.
    for (const one of [
      "analyses WHERE kind = 'question' AND json_extract(snapshot, '$.only') IS NOT NULL AND answer IS NOT NULL",
      'findings WHERE excluded = 1',
      "selections WHERE status = 'incomplete'",
      "selections WHERE made_name IS NULL AND name = 'The shore in December'",
      'collections WHERE name IS NOT NULL',
    ]) expect(count(one), one).toBe(1);
    expect(count("analyses WHERE kind = 'question' AND answer IS NOT NULL")).toBe(3);
    openUpToDate(file).close();
    expect(look(file, (d) => d.prepare('PRAGMA user_version').get()!.user_version)).toBe(6);
    expect(TABLES.map(count)).toEqual(stored);
    const [backup] = fs.readdirSync(path.dirname(file)).filter((f) => f.includes('.backup'));
    expect(backup).toMatch(/\.v3-\d{8}T\d{6}Z\.backup\.sqlite$/);
  });

  it('works as well after a conversion of another spec that changed the runs', () => {
    const file = versionThree('other-spec');
    const d = new DatabaseSync(file);
    const kinds = String(d.prepare("SELECT sql FROM sqlite_schema WHERE name = 'runs'").get()!.sql).replace(/kind IN \(([^)]*)\)/, "kind IN ($1, 'scope')");
    // Newer versions of Node guard the schema unless asked not to.
    d.enableDefensive?.(false);
    d.exec('PRAGMA foreign_keys = OFF; PRAGMA writable_schema = ON');
    d.prepare("UPDATE sqlite_schema SET sql = ? WHERE name = 'runs'").run(kinds);
    d.exec('PRAGMA writable_schema = RESET; ALTER TABLE runs ADD COLUMN scope_note TEXT; CREATE INDEX runs_scope_idx ON runs(scope_note)');
    d.exec("UPDATE runs SET scope_note = 'kept', kind = 'scope' WHERE id = 'run_question'");
    const before = d.prepare('SELECT rowid, * FROM runs').all();
    conversionComments.apply(d);
    expect(d.prepare('SELECT rowid, * FROM runs').all()).toEqual(before.map((row) => ({ ...row, comment_set_id: null })));
    expect(d.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'runs_scope_idx'").get()).toBeTruthy();
    d.exec("UPDATE runs SET kind = 'comments' WHERE id = 'run_question'");
    d.close();
  });

  it('gives a database of every release the shape of a new one, and lets a run be a fetch of comments', () => {
    const shapeOf = (file: string) => {
      const d = openUpToDate(file);
      try {
        d.exec("INSERT INTO projects (id, name, brief_json, seeds_json, settings_json, created_at, updated_at) VALUES ('p', 'p', '{}', '[]', '{}', '', '')");
        d.exec("INSERT INTO runs (id, project_id, status, phase, stats_json, created_at, updated_at, kind) VALUES ('r', 'p', 'done', 'done', '{}', '', '', 'comments')");
        return shape(d);
      } finally {
        d.close();
      }
    };
    const fresh = shapeOf(path.join(dir, 'fresh', 'db.sqlite'));
    for (const [name, make] of [...SOURCES, ['0.3.1', (n: string) => frozen(n, FROZEN_SQL)] as const]) {
      expect(shapeOf(make(`shape-${name}`)), name).toEqual(fresh);
    }
  });
});
