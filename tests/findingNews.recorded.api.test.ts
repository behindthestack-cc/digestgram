import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { tmp } from './fixtures/bubble.js';
import { FROZEN_040_SQL, FROZEN_050_SQL, FROZEN_060_SQL, FROZEN_070_SQL, FROZEN_080_SQL, FROZEN_SQL } from './helpers/frozenDb.js';
import { madeOf, refresh } from './helpers/refreshApp.js';
import { ask, rows, walk } from './helpers/refreshWorld.js';
import { openUpToDate } from '../src/server/upgrade.js';
import { parseQuestionSnapshot } from '../src/server/snapshot.js';

/**
 * Two analyses are said not to have asked the same (#164). Nobody could say so of something that isn't
 * recorded, but a question's snapshot always has everything: questions came with release 0.6.0, which
 * wrote every field as recorded, as every version since; a refresh copies them. The conversions of
 * older databases made only analyses of digests, and those are in no line of a question.
 */

type Known = { origin?: string };
function origins(of: unknown): string[] {
  if (typeof of !== 'object' || of === null) return [];
  const { origin } = of as Known;
  return typeof origin === 'string' ? [origin] : Object.values(of).flatMap(origins);
}
const stored = (d: DatabaseSync) => (d.prepare("SELECT snapshot FROM analyses WHERE kind = 'question'").all() as { snapshot: string }[]).map((r) => r.snapshot);

function allRecorded(snapshots: string[]) {
  for (const json of snapshots) {
    const snapshot = parseQuestionSnapshot(json);
    const known = origins([snapshot.question, snapshot.columns, snapshot.language, snapshot.instructions, snapshot.models, snapshot.temperature, snapshot.reasoningEffort, snapshot.wording]);
    expect(known).toEqual(Array(9).fill('recorded'));
    // One that lacked a field couldn't be read at all.
    const { language: _, ...without } = JSON.parse(json) as Record<string, unknown>;
    expect(() => parseQuestionSnapshot(JSON.stringify(without))).toThrow();
  }
}

describe('what a question’s snapshot has recorded', () => {
  it.each([
    ['0.3.0 and before', FROZEN_SQL, 0],
    ['0.4.0', FROZEN_040_SQL, 0],
    ['0.5.0', FROZEN_050_SQL, 0],
    ['0.6.0', FROZEN_060_SQL, 1],
    ['0.7.0', FROZEN_070_SQL, 1],
    ['0.8.0', FROZEN_080_SQL, 1],
  ])('is everything that is compared, in a database of %s', (name, sql, least) => {
    const file = path.join(tmp, `recorded-${name.slice(0, 5)}.sqlite`);
    const old = new DatabaseSync(file);
    old.exec(fs.readFileSync(sql, 'utf8'));
    old.close();
    const d = openUpToDate(file);
    const snapshots = stored(d);
    d.close();
    if (least) expect(snapshots.length).toBeGreaterThanOrEqual(least);
    else expect(snapshots).toEqual([]);
    allRecorded(snapshots);
  });

  it('is everything also in a new question and its refresh', async () => {
    const first = await walk();
    const ids = [await ask(first.selectionId), madeOf(await refresh(first.collectionId), 'analysis')];
    allRecorded(ids.map((id) => rows<{ snapshot: string }>('SELECT snapshot FROM analyses WHERE id = ?', id)[0]!.snapshot));
  });
});
