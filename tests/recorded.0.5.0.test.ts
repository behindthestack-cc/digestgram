import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { record } from '../scripts/record-answers.js';
import { ADDED_FIELDS_050, REFUSED_LIMITS, recordedAlready, takingOut } from './helpers/addedFields.js';
import { buildFrozenDb, checksums, FROZEN_050_SQL, readTree } from './helpers/frozenDb.js';

/**
 * What the app answers on the database of release 0.5.0, compared with what the code of v0.5.0
 * answered. tests/recorded/api-0.5.0/ is frozen: never record it again to make a failure go away.
 * It was made with `record-answers.ts <database> <folder> --parts` in a checkout of that tag.
 * Its own file, because the app opens one database per process.
 */

const RECORDED = path.join(process.cwd(), 'tests', 'recorded', 'api-0.5.0');

describe('the answers recorded with 0.5.0', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-recorded-050-'));
  let frozen: ReturnType<typeof buildFrozenDb>;
  let before: (string | null)[];

  beforeAll(() => {
    frozen = buildFrozenDb(tmp, FROZEN_050_SQL);
    before = checksums(frozen.file);
  });
  afterAll(() => {
    frozen.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('are what the app answers on that database', { timeout: 60_000 }, async () => {
    const out = path.join(tmp, 'answers');
    const added = takingOut(ADDED_FIELDS_050, REFUSED_LIMITS);
    await record(frozen.file, out, added, true);
    const got = readTree(out);
    const want = readTree(RECORDED);
    expect(Object.keys(got).sort()).toEqual(Object.keys(want).sort());
    for (const name of Object.keys(want).sort()) expect(got[name], name).toBe(want[name]);
    expect(added.unmatched(), 'entries that match nothing').toEqual([]);
    expect(checksums(frozen.file)).toEqual(before);
  });

  it('have none of the fields listed as added', () => {
    const answers = Object.values(readTree(RECORDED)).flatMap((text) =>
      Object.entries<{ body?: unknown }>(JSON.parse(text)).map(([url, a]): [string, unknown] => [url, a.body]),
    );
    expect(recordedAlready(ADDED_FIELDS_050, answers)).toEqual([]);
  });
});
