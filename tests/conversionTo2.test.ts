import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { convertedResults } from '../src/server/convertedResults.js';
import { openUpToDate } from '../src/server/upgrade.js';
import { parseAnalysisSnapshot } from '../src/server/snapshot.js';
import type { AnalysisSnapshotV2 } from '../src/server/snapshot.js';
import type { DigestMeta } from '../src/shared/types.js';
import { buildFrozenDb, checksum, FROZEN_040_SQL, FROZEN_SQL } from './helpers/frozenDb.js';
import { nodeArgs, stopProcess } from './helpers/serverProcess.js';

/** The conversion of a database to version 2 (#84). */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-v2-'));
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

describe('the conversion to version 2', { timeout: 60_000 }, () => {
  it('converts a database of 0.4.0 after a backup, and keeps every row', async () => {
    const app = install('from-040', FROZEN_040_SQL);
    // What the old database had. Columns that version 2 adds, now or in a later ticket, are not compared.
    const rows = rowsOf(look(app.file, columnsOf));
    const original = look(app.file, rows);
    expect(original.collection_posts!.length).toBeGreaterThan(100);

    const result = await start(app);

    expect(result.code, result.err).toBeNull();
    expect(result.out).toContain(`Converting the database at ${app.file} from version 1 to 3.`);
    const [backup, ...more] = fs.readdirSync(path.dirname(app.file)).filter((name) => name.includes('.backup'));
    expect(more).toEqual([]);
    expect(backup).toMatch(/^digestgram\.v1-\d{8}T\d{6}Z\.backup\.sqlite$/);
    expect(look(path.join(path.dirname(app.file), backup!), rows)).toEqual(original);
    expect(look(app.file, (d) => d.prepare('PRAGMA user_version').get()!.user_version)).toBe(3);
    expect(look(app.file, rows)).toEqual(original);
    // Nothing is known about the old posts.
    expect(
      look(app.file, (d) => d.prepare('SELECT count(*) AS n FROM collection_posts WHERE comments IS NOT NULL OR reactions_json IS NOT NULL').get()!.n),
    ).toBe(0);
  });

  it('says of every old run that it was a walk, and of every old selection that it has no name', async () => {
    const app = install('kinds', FROZEN_040_SQL);
    expect((await start(app)).code).toBeNull();

    expect(look(app.file, (d) => d.prepare('SELECT DISTINCT kind FROM runs').all().map((r) => r.kind))).toEqual(['walk']);
    expect(look(app.file, (d) => d.prepare('SELECT count(*) AS n FROM selections WHERE name IS NOT NULL').get()!.n)).toBe(0);
  });

  it('gives a database of version 0 and one of version 1 the shape of a new one', () => {
    const shapeOf = (name: string, sqlFile?: string) => {
      const d = openUpToDate(install(name, sqlFile).file);
      try {
        return shape(d);
      } finally {
        d.close();
      }
    };
    const fresh = shapeOf('fresh');
    expect(shapeOf('shape-v0', FROZEN_SQL)).toEqual(fresh);
    expect(shapeOf('shape-v1', FROZEN_040_SQL)).toEqual(fresh);
  });

  it('is refused for a database of 0.4.0 that lost its version, which is told to set 1', () => {
    const app = install('lost-version', FROZEN_040_SQL);
    const d = new DatabaseSync(app.file);
    d.exec('PRAGMA user_version = 0');
    d.close();
    const before = checksum(app.file);

    expect(() => openUpToDate(app.file)).toThrow(/no version number.*PRAGMA user_version = 1"/);
    expect(checksum(app.file)).toBe(before);
  });

  it('is rolled back, with no backup left, when it says something about an old post', async () => {
    const app = install('broken', FROZEN_040_SQL);
    const before = checksum(app.file);

    const result = await start(app, 'preloadBrokenConversionTo2.ts');

    expect(result.code).toBe(1);
    expect(result.err).toMatch(/collection_posts\.comments holds a value.*The database was not changed/);
    expect(checksum(app.file)).toBe(before);
    expect(fs.readdirSync(path.dirname(app.file)).filter((name) => name.includes('.backup'))).toEqual([]);
  });
});

describe('what the conversion to version 2 works out for stored runs (#89)', { timeout: 60_000 }, () => {
  /** The database of 0.4.0, changed by `sql` and then converted. */
  const convertedFrom040 = (name: string, sql = '') => {
    const { file } = install(`results-${name}`, FROZEN_040_SQL);
    const old = new DatabaseSync(file);
    old.exec(sql);
    old.close();
    return openUpToDate(file);
  };
  const snapshotsOf = (d: DatabaseSync, status: string) =>
    d.prepare('SELECT snapshot FROM analyses WHERE status = ?').all(status).map((r) => parseAnalysisSnapshot(String(r.snapshot)));

  it('says of an analysis without a digest which model of Jev judged only as surely as its selection does', () => {
    const jevOf = (name: string, enabled: string) => {
      const d = convertedFrom040(
        name,
        `UPDATE selections SET snapshot = json_set(snapshot, '$.jev.enabled', json('${enabled}'))
         WHERE id IN (SELECT selection_id FROM analyses WHERE status = 'digest_deleted')`,
      );
      try {
        return snapshotsOf(d, 'digest_deleted').map((s) => s.models.jev);
      } finally {
        d.close();
      }
    };
    expect(jevOf('jev-on', '{"origin":"recorded","recorded":true}')).toEqual([{ origin: 'recorded', recorded: 'invented/jev' }]);
    expect(jevOf('jev-off', '{"origin":"reconstructed","reconstructed":false,"from":"its verdicts"}')).toEqual([
      { origin: 'reconstructed', reconstructed: null, from: 'its verdicts' },
    ]);
    expect(jevOf('jev-unknown', '{"origin":"unknown"}')).toEqual([{ origin: 'unknown' }]);
  });

  it('gets past rows that no release wrote, and says unknown of what they hold', () => {
    const d = convertedFrom040(
      'odd',
      `UPDATE digests SET meta_json = json_set(meta_json, '$.models', json('{"writer":null,"filter":7,"jev":null}'), '$.windowTo', 5);
       UPDATE runs SET stats_json = '[]';
       DELETE FROM run_events;`,
    );
    try {
      for (const s of snapshotsOf(d, 'done') as AnalysisSnapshotV2[]) {
        expect([s.models.writer.origin, s.models.filter.origin, s.window.untilUnix.origin]).toEqual(['unknown', 'unknown', 'unknown']);
        expect(s.models.jev).toEqual({ origin: 'recorded', recorded: null });
      }
      expect(d.prepare('SELECT count(*) AS n FROM collections WHERE read_ended IS NOT NULL').get()!.n).toBe(0);
    } finally {
      d.close();
    }
  });

  it('is refused when an analysis has a snapshot that the app could not read', () => {
    const d = convertedFrom040('unreadable');
    try {
      expect(convertedResults.compare(d)).toEqual([]);
      d.exec("UPDATE analyses SET snapshot = json_remove(snapshot, '$.limits') WHERE status = 'digest_deleted'");
      d.exec(`UPDATE collections SET read_ended = '{"origin":"reconstructed","from":"x"}' WHERE id = (SELECT min(id) FROM collections)`);
      expect(convertedResults.compare(d)).toEqual([
        '1 analyses have no readable snapshot',
        "1 collections hold an end of reading that isn't a reconstructed time",
      ]);
    } finally {
      d.close();
    }
  });

  it('says when the reading of a collection ended, as reconstructed, or nothing', () => {
    const d = convertedFrom040('read-ended');
    try {
      const rows = d
        .prepare('SELECT c.read_ended, r.id AS run_id FROM collections c JOIN runs r ON r.collection_id = c.id')
        .all();
      const values = rows.map((r) => (r.read_ended === null ? null : (JSON.parse(String(r.read_ended)) as Record<string, string>)));
      expect(values.filter(Boolean).length).toBeGreaterThan(0);
      for (const value of values.filter(Boolean)) {
        expect(value).toMatchObject({ origin: 'reconstructed', from: expect.any(String), reconstructed: expect.any(String) });
      }
      // A run that was stopped with the server says nothing of when it read last.
      const stopped = d
        .prepare("SELECT c.read_ended FROM collections c JOIN runs r ON r.collection_id = c.id WHERE r.error = 'The server stopped during this run.'")
        .all();
      for (const row of stopped) expect(row.read_ended).toBeNull();
    } finally {
      d.close();
    }
  });

  it('gives every stored analysis a snapshot of what its digest holds, and keeps the digests byte for byte', () => {
    const app = install('analyses', FROZEN_040_SQL);
    const digests = (file: string) =>
      look(file, (d) => d.prepare('SELECT id, html, doc_json, meta_json, analysis_id FROM digests ORDER BY id').all());
    const before = digests(app.file);

    const d = openUpToDate(app.file);
    try {
      const rows = d
        .prepare('SELECT a.snapshot, g.meta_json FROM analyses a LEFT JOIN digests g ON g.analysis_id = a.id')
        .all();
      expect(rows.length).toBeGreaterThan(2);
      for (const row of rows) {
        const snapshot = parseAnalysisSnapshot(String(row.snapshot)) as AnalysisSnapshotV2;
        expect(snapshot.limits.writerPostChars).toEqual({ origin: 'unknown' });
        expect(snapshot.proofreading).toEqual({ origin: 'unknown' });
        if (row.meta_json !== null) {
          const meta = JSON.parse(String(row.meta_json)) as DigestMeta;
          expect(snapshot.topicStatement).toEqual({ origin: 'recorded', recorded: meta.topicStatement });
          expect(snapshot.models.writer).toEqual({ origin: 'recorded', recorded: meta.models.writer });
          expect(snapshot.window.untilUnix.origin).toBe('recorded');
        }
      }
    } finally {
      d.close();
    }
    expect(digests(app.file)).toEqual(before);
  });
});
