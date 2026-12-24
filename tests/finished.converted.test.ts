import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { openUpToDate } from '../src/server/upgrade.js';
import { buildFrozenDb, FROZEN_SQL } from './helpers/frozenDb.js';

/** Which state the collection and the selection of a run from an earlier release get (#77). */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-converted-states-'));
const opened: DatabaseSync[] = [];
afterAll(() => {
  for (const d of opened) d.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

/** The frozen database, changed by `sql` and then converted. */
function converted(name: string, sql = ''): DatabaseSync {
  const folder = path.join(dir, name);
  fs.mkdirSync(folder);
  const frozen = buildFrozenDb(folder);
  frozen.close();
  const before = new DatabaseSync(frozen.file);
  before.exec(sql);
  before.close();
  const d = openUpToDate(frozen.file);
  opened.push(d);
  return d;
}

/** `[collection, selection]` of a run. */
const states = (d: DatabaseSync, runId: string) => {
  const row = d
    .prepare(
      `SELECT c.status AS collection, s.status AS selection FROM runs r
       JOIN collections c ON c.id = r.collection_id JOIN selections s ON s.id = r.selection_id WHERE r.id = ?`,
    )
    .get(runId)!;
  return [row.collection, row.selection];
};

/** The ids in the order the script made the runs; see scripts/make-frozen-db.ts. */
const runIds = fs
  .readFileSync(FROZEN_SQL, 'utf8')
  .split('\n')
  .filter((line) => line.startsWith('INSERT INTO runs '))
  .map((line) => /VALUES \(\d+,'(run_\w+)'/.exec(line)![1]!);

describe('the states of converted runs', () => {
  const d = converted('frozen');
  const byError = (error: string) => d.prepare('SELECT id FROM runs WHERE error = ?').get(error)!.id as string;

  it('has no collection or selection that is being made', () => {
    const count = d
      .prepare(
        `SELECT count(*) AS n FROM (SELECT status FROM collections UNION ALL SELECT status FROM selections)
         WHERE status IS NULL OR status NOT IN ('finished', 'incomplete')`,
      )
      .get()!;
    expect(count.n).toBe(0);
  });

  it.each([
    // Stopped in the walk: the last level was read and not judged.
    ['run_m9s9xuo0p4mjph0z', ['incomplete', 'incomplete']],
    // Stopped in the filter model: the walk was over, and some posts have no answer of Jev.
    ['run_m9jpaqo0q52b36po', ['finished', 'incomplete']],
    // Stopped after the digest was stored.
    ['run_m9tpdpc0fbxq55cq', ['finished', 'finished']],
  ])('gives %s, which the server was stopped under, %j', (runId, expected) => {
    expect(states(d, runId)).toEqual(expected);
  });

  it.each([
    ['The writer model is down.', 'incomplete'],
    ['The writer model gave no digest.', 'finished'],
    ['No posts survived filtering.', 'finished'],
    ['None of the seed channels could be resolved.', 'incomplete'],
  ])('sees from what is stored how far the run "%s" came', (error, collection) => {
    expect(states(d, byError(error))[0]).toBe(collection);
  });

  it('finishes the selection of a run only when every post was judged', () => {
    expect(states(d, byError('No posts survived filtering.'))).toEqual(['finished', 'finished']);
    const done = d.prepare("SELECT id FROM runs WHERE status = 'done' ORDER BY id").all();
    for (const { id } of done) expect(states(d, id as string)[0]).toBe('finished');
  });

  it('gives a cancelled run nothing finished, however much it had judged', () => {
    for (const { id } of d.prepare("SELECT id FROM runs WHERE status = 'cancelled'").all()) {
      expect(states(d, id as string)).toEqual(['incomplete', 'incomplete']);
    }
  });

  it.each([
    ['a phase event of the writer', "INSERT INTO run_events (run_id, ts, type, level, message, data_json) VALUES ('RUN', 1, 'phase', 'info', 'w', '{\"phase\":\"write\"}')", 'finished'],
    ['a phase event of the walk', "INSERT INTO run_events (run_id, ts, type, level, message, data_json) VALUES ('RUN', 1, 'phase', 'info', 'j', '{\"phase\":\"jev\"}')", 'incomplete'],
    ['the stored note that the filter model ran', "UPDATE runs SET stats_json = '{\"llmFilterUsed\":true}' WHERE id = 'RUN'", 'finished'],
    ['its phase', "UPDATE runs SET status = 'running', phase = 'proofread' WHERE id = 'RUN'", 'finished'],
    ['a digest', "INSERT INTO digests SELECT 'dig_x', project_id, 'RUN', 't', 's', 's', 'h', '{}', '{}', created_at FROM runs WHERE id = 'RUN'", 'finished'],
    ['nothing: no events, unreadable stats', "DELETE FROM run_events WHERE run_id = 'RUN'; UPDATE runs SET stats_json = 'x' WHERE id = 'RUN'", 'incomplete'],
  ])('takes %s as what it says', (name, sql, collection) => {
    // A failed run of which the frozen database holds no sign of the walk's end.
    const runId = byError('None of the seed channels could be resolved.');
    expect(runIds).toContain(runId);
    const changed = converted(name.replaceAll(/\W+/g, '-'), sql.replaceAll('RUN', runId));
    expect(states(changed, runId)[0]).toBe(collection);
  });
});
