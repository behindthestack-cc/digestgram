import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseCollectionSnapshot, parseSelectionSnapshot, type Value } from '../src/server/snapshot.js';
import { convertFrozenDb } from './helpers/frozenDb.js';

/** What the conversion can and cannot say about the runs of earlier releases (#76). */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-converted-snapshots-'));
const opened: DatabaseSync[] = [];
afterAll(() => {
  for (const d of opened) d.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

function converted(name: string, sql = ''): DatabaseSync {
  const d = convertFrozenDb(dir, name, sql);
  opened.push(d);
  return d;
}

function snapshotsOf(d: DatabaseSync, where: string) {
  const rows = d
    .prepare(
      `SELECT r.id, c.snapshot AS collection, s.snapshot AS selection FROM runs r
       JOIN collections c ON c.id = r.collection_id JOIN selections s ON s.id = r.selection_id
       JOIN projects p ON p.id = r.project_id WHERE ${where} ORDER BY r.id`,
    )
    .all();
  expect(rows.length).toBeGreaterThan(0);
  return rows.map((row) => ({
    collection: parseCollectionSnapshot(String(row.collection)),
    selection: parseSelectionSnapshot(String(row.selection)),
  }));
}

/** Each value by its path, as its origin. */
function origins(node: unknown, prefix = ''): Record<string, string> {
  if (typeof node !== 'object' || node === null) return {};
  if ('origin' in node) return { [prefix]: (node as Value<unknown>).origin };
  return Object.assign({}, ...Object.entries(node).map(([k, v]) => origins(v, prefix ? `${prefix}.${k}` : k)));
}

/** The paths of each origin, so that a test lists what is recorded and reconstructed and unknown. */
function byOrigin(snapshot: object): Record<string, string[]> {
  const out: Record<string, string[]> = { recorded: [], reconstructed: [], unknown: [] };
  for (const [key, origin] of Object.entries(origins(snapshot))) out[origin]!.push(key);
  return out;
}

const TOPIC = ['topicStatement', 'coverage', 'filterRules'];
const walkTopic = TOPIC.map((k) => `walkTopic.${k}`);
const criteria = TOPIC.map((k) => `criteria.${k}`);
const WALK = ['depth', 'postsPerChannel', 'maxSimilarPerChannel', 'maxChannelsTotal'].map((k) => `walk.${k}`);
const CONFIG_OF_COLLECTION = ['joinCap', 'gate.expandMinKeptPosts', 'gate.expandMinChannelScore', 'gate.gateSamplePosts'];
/** What the reader of version 2 says of the collections that a conversion wrote in version 1. */
const NOT_IN_COLLECTION_V1 = ['walkThresholds.relevanceThreshold', 'walkThresholds.minSignal'];
/** And of their selections: there was no other wording, no other list of dropped kinds, and none started from another. */
const SINCE_VERSION_2 = ['wording', 'dropKinds', 'startedFrom'];
const CONFIG_OF_SELECTION = [
  'thresholds.relevanceThreshold',
  'thresholds.minSignal',
  ...['minTextLength', 'minViews', 'dropForwards', 'dropLinkOnly', 'dropAdPatterns', 'adPatterns', 'nearDuplicateThreshold', 'languages'].map(
    (k) => `prefilter.${k}`,
  ),
  ...['maxCharsPerPost', 'maxPostsPerRequest', 'maxCharsPerRequest', 'askKind'].map((k) => `jev.${k}`),
];
const CODE = ['linkOnlyMinLetters', 'scriptMinLetters', 'scriptMinShare', 'simhashBits', 'shingles', 'languageScripts'].map((k) => `prefilter.${k}`);

const sorted = (o: Record<string, string[]>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, [...v].sort()]));

function expectOrigins(snapshot: object, expected: Record<string, string[]>): void {
  expect(sorted(byOrigin(snapshot))).toEqual(sorted({ recorded: [], reconstructed: [], unknown: [], ...expected }));
}

describe('the snapshots of converted runs', () => {
  let d: DatabaseSync;
  beforeAll(() => {
    d = converted('frozen');
  });

  const UNCHANGED = "p.updated_at < r.created_at";
  const CHANGED = 'p.updated_at >= r.created_at';
  const WITH_WINDOW = "json_extract(r.stats_json, '$.lookbackHours') IS NOT NULL";

  it('records the project values of a run whose project did not change since', () => {
    const collectionOrigins = {
      recorded: [...walkTopic, 'seeds', 'window.hours', ...WALK],
      reconstructed: ['window.sinceUnix'],
      unknown: [...CONFIG_OF_COLLECTION, ...NOT_IN_COLLECTION_V1],
    };
    const [finished] = snapshotsOf(d, `p.name = 'Rock pools' AND ${WITH_WINDOW} AND r.digest_id IS NOT NULL`);
    expectOrigins(finished!.collection, collectionOrigins);
    expectOrigins(finished!.selection, {
      recorded: [...criteria, 'jev.enabled', 'jev.model', ...SINCE_VERSION_2],
      reconstructed: CODE,
      unknown: CONFIG_OF_SELECTION,
    });
    // Without a digest nothing says whether Jev was on but the run's count of its requests.
    const [failed] = snapshotsOf(d, `p.name = 'Rock pools' AND ${WITH_WINDOW} AND r.digest_id IS NULL`);
    expectOrigins(failed!.collection, collectionOrigins);
    expectOrigins(failed!.selection, {
      recorded: [...criteria, 'jev.model', ...SINCE_VERSION_2],
      reconstructed: ['jev.enabled', ...CODE],
      unknown: CONFIG_OF_SELECTION,
    });
  });

  it('records the window of a run of the first release, which stored none, from the unchanged project', () => {
    const [first] = snapshotsOf(d, `p.name = 'Rock pools' AND NOT ${WITH_WINDOW}`);
    expect(first!.collection.window.hours).toEqual({ origin: 'recorded', recorded: 168 });
    expect(first!.collection.window.sinceUnix.origin).toBe('reconstructed');
  });

  it('reconstructs from the project as it is now what a run did not store, when the project changed', () => {
    // The first-release run whose writer failed: no digest, no window, project changed the day after.
    const [failed] = snapshotsOf(d, `${CHANGED} AND NOT ${WITH_WINDOW} AND r.digest_id IS NULL AND r.error LIKE '%writer%'`);
    expectOrigins(failed!.collection, {
      reconstructed: [...walkTopic, 'seeds', 'window.hours', 'window.sinceUnix', ...WALK],
      unknown: [...CONFIG_OF_COLLECTION, ...NOT_IN_COLLECTION_V1],
    });
    expectOrigins(failed!.selection, {
      recorded: ['jev.model', ...SINCE_VERSION_2],
      reconstructed: [...criteria, 'jev.enabled', ...CODE],
      unknown: CONFIG_OF_SELECTION,
    });
    expect(failed!.selection.criteria.topicStatement).toEqual({
      origin: 'reconstructed',
      reconstructed: 'Mussels on harbour walls',
      from: 'the project as it is now, which was changed at or after the start of the run',
    });
    // The seeds are the channels the walk started from, not the project's new one.
    expect(failed!.collection.seeds).toMatchObject({
      origin: 'reconstructed',
      reconstructed: [{ username: 'invented_pool' }, { username: 'invented_spray' }],
    });
  });

  it('records the topic statement that the digest of a run stored, although the project changed', () => {
    const [withDigest] = snapshotsOf(d, "r.id IN (SELECT run_id FROM digests WHERE title = 'Stored, but its run does not know')");
    expect(withDigest!.collection.window.hours.origin).toBe('recorded');
    const patched = converted(
      'patched-after-digest',
      "UPDATE projects SET updated_at = '2026-01-01' WHERE name = 'Harbour walls'",
    );
    const [again] = snapshotsOf(patched, "r.id IN (SELECT run_id FROM digests WHERE title = 'Stored, but its run does not know')");
    expect(again!.selection.criteria.topicStatement).toEqual({ origin: 'recorded', recorded: 'Life in rock pools' });
    expect(again!.selection.criteria.coverage.origin).toBe('reconstructed');
  });

  it('takes a project changed in the same millisecond as the run started for changed', () => {
    const same = converted('same-time', "UPDATE projects SET updated_at = (SELECT min(created_at) FROM runs WHERE project_id = projects.id)");
    const [run] = snapshotsOf(same, "r.created_at = p.updated_at AND p.name = 'Allotment gardens'");
    expect(run!.collection.walk.depth.origin).toBe('reconstructed');
  });

  it('keeps apart Jev on, off and unknown where the digest does not say', () => {
    const enabled = (name: string, sql: string) =>
      snapshotsOf(converted(name, sql), "p.name = 'Night trains'")[0]!.selection.jev.enabled;
    const stats = (calls: number) => `UPDATE runs SET stats_json = json_set(stats_json, '$.cost.jevCalls', ${calls}) WHERE project_id = (SELECT id FROM projects WHERE name = 'Night trains')`;
    expect(enabled('jev-asked', stats(2))).toMatchObject({ origin: 'reconstructed', reconstructed: true });
    expect(enabled('jev-silent', stats(0))).toEqual({ origin: 'unknown' });
    const oneRun = "(SELECT min(id) FROM runs WHERE project_id = (SELECT id FROM projects WHERE name = 'Night trains'))";
    const off = `INSERT INTO run_posts (run_id, channel_tg_id, msg_id, date, text, jev_json)
      VALUES (${oneRun}, '-1001', 1, 1, 'x', '{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');`;
    const first = converted('jev-off', `${stats(0)}; ${off}`);
    expect(snapshotsOf(first, `r.id = ${oneRun}`)[0]!.selection.jev.enabled).toMatchObject({
      origin: 'reconstructed',
      reconstructed: false,
    });
  });

  it('reads the window of a run without one from its digest, when the project changed', () => {
    const windowed = converted(
      'digest-window',
      `UPDATE projects SET updated_at = '2026-01-01';
       UPDATE digests SET meta_json = json_set(meta_json, '$.windowFrom', '2025-04-05 09:00 UTC') WHERE title = 'An older digest';`,
    );
    const [run] = snapshotsOf(windowed, "r.id = (SELECT run_id FROM digests WHERE title = 'An older digest')");
    expect(run!.collection.window.hours).toMatchObject({ origin: 'reconstructed', reconstructed: 168 });
  });

  it('works out the gate and the join cap from the reasons it gave its channels', () => {
    const reasoned = converted(
      'gate-reasons',
      `UPDATE run_channels SET status = 'gated_out', reason = 'score 0.2 below 0.35' WHERE tg_id = '-1009000004';
       UPDATE run_channels SET status = 'gated_out', reason = 'only 1 surviving post(s), needs 2' WHERE tg_id = '-1009000006';
       UPDATE run_channels SET status = 'gated_out', reason = 'join cap reached' WHERE tg_id = '7003';`,
    );
    const [run] = snapshotsOf(reasoned, `p.name = 'Rock pools' AND ${WITH_WINDOW} AND r.digest_id IS NOT NULL`);
    expect(run!.collection.gate).toMatchObject({
      expandMinChannelScore: { origin: 'reconstructed', reconstructed: 0.35 },
      expandMinKeptPosts: { origin: 'reconstructed', reconstructed: 2 },
      gateSamplePosts: { origin: 'unknown' },
    });
    // Two channels were expanded before the cap was reached.
    expect(run!.collection.joinCap).toMatchObject({ origin: 'reconstructed', reconstructed: 2 });
  });

  it('are the same in every time zone, also for times that name none', () => {
    const zone = process.env.TZ;
    const inZone = (tz: string) => {
      process.env.TZ = tz;
      const d = converted(
        `zone-${tz.replace('/', '-')}`,
        `UPDATE runs SET stats_json = json_set(stats_json, '$.startedAt', '2025-04-12 09:00:00');
         UPDATE projects SET updated_at = '2026-01-01';
         UPDATE digests SET meta_json = json_set(meta_json, '$.windowFrom', '2025-04-05 09:00');`,
      );
      return d.prepare('SELECT id, snapshot FROM collections ORDER BY id').all();
    };
    try {
      expect(inZone('Asia/Tokyo')).toEqual(inZone('America/New_York'));
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });

  it('do not stop the conversion for a stored value of the wrong type', () => {
    const odd = converted(
      'wrong-types',
      `UPDATE projects SET brief_json = '{"topicStatement":"Night trains","filterRules":[5]}' WHERE name = 'Night trains';
       UPDATE digests SET meta_json = json_set(meta_json, '$.models', 'none');`,
    );
    expect(snapshotsOf(odd, "p.name = 'Night trains'")[0]!.selection.criteria.filterRules).toEqual({ origin: 'unknown' });
    expect(snapshotsOf(odd, `p.name = 'Rock pools' AND r.digest_id IS NOT NULL`)[0]!.selection.jev.enabled).toMatchObject({
      origin: 'reconstructed',
      reconstructed: true,
    });
  });

  it('keeps what is missing or broken unknown', () => {
    const broken = converted(
      'broken',
      `UPDATE runs SET stats_json = '{}' WHERE project_id = (SELECT id FROM projects WHERE name = 'Night trains');
       UPDATE projects SET brief_json = 'no json', settings_json = '{}', seeds_json = 'null' WHERE name = 'Night trains';`,
    );
    const [run] = snapshotsOf(broken, "p.name = 'Night trains'");
    expectOrigins(run!.collection, {
      reconstructed: [],
      unknown: [...walkTopic, 'seeds', 'window.hours', 'window.sinceUnix', ...WALK, ...CONFIG_OF_COLLECTION, ...NOT_IN_COLLECTION_V1],
    });
    expectOrigins(run!.selection, { recorded: SINCE_VERSION_2, reconstructed: CODE, unknown: [...criteria, 'jev.enabled', 'jev.model', ...CONFIG_OF_SELECTION] });
  });

  it('are the same when the same database is converted again', () => {
    const all = (db: DatabaseSync) =>
      db.prepare('SELECT snapshot FROM collections UNION ALL SELECT snapshot FROM selections ORDER BY 1').all();
    expect(all(converted('again'))).toEqual(all(d));
    // The conversion is frozen. A new checksum means that a change elsewhere reached into it.
    expect(createHash('sha256').update(JSON.stringify(all(d))).digest('hex')).toBe('a1b09ce4515f55bda43a11b8958040a015256bfe8abd8a41412232007bfab382');
  });
});
