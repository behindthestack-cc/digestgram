import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { record } from '../scripts/record-answers.js';
import { buildFrozenDb, checksums, readTree } from './helpers/frozenDb.js';

/**
 * What the app answers on the frozen database, compared with what the unchanged code (v0.3.1)
 * answered. tests/recorded/ is frozen: never record it again to make a failure go away.
 */

const RECORDED = path.join(process.cwd(), 'tests', 'recorded', 'api');

/** File by file, so that a failure names the file and shows the lines that differ. */
function expectRecorded(dir: string): void {
  const got = readTree(dir);
  const want = readTree(RECORDED);
  expect(Object.keys(got).sort()).toEqual(Object.keys(want).sort());
  for (const name of Object.keys(want).sort()) expect(got[name], name).toBe(want[name]);
}

describe('the recorded answers', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-recorded-'));
  let frozen: ReturnType<typeof buildFrozenDb>;
  let before: (string | null)[];

  beforeAll(() => {
    frozen = buildFrozenDb(tmp);
    before = checksums(frozen.file);
    // The rows are in the -wal file: a recorder that copied only the database would see none.
    expect(before[1]).not.toBeNull();
  });
  afterAll(() => {
    frozen.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('are what the app answers on the frozen database', { timeout: 60_000 }, async () => {
    const out = path.join(tmp, 'in-process');
    await record(frozen.file, out);
    expectRecorded(out);
    expect(checksums(frozen.file)).toEqual(before);
  });

  it('come out of the command line too, which leaves the given database as it was', { timeout: 60_000 }, () => {
    const out = path.join(tmp, 'command-line');
    const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/record-answers.ts', frozen.file, out], {
      encoding: 'utf8',
    });
    expect(result.status, result.stderr).toBe(0);
    expectRecorded(out);
    expect(checksums(frozen.file)).toEqual(before);
  });
});
