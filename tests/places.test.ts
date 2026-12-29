import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isHeld, PLACES, takePlaces } from './helpers/places.js';

/** The places that all test runs on one machine share, in a folder of the test's own. */

let folder: string;
beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-places-'));
});

/** Asks for places and says what has happened so far: nothing, waiting or has. */
function ask(count: number) {
  const run = { state: 'asks', giveBack: () => {} };
  const has = takePlaces(count, folder, () => (run.state = 'waits')).then((giveBack) => Object.assign(run, { state: 'has', giveBack }));
  return { run, has };
}

describe('the places for test runs', () => {
  it('lets the fifth run wait until another gives its place back', async () => {
    const first = Array.from({ length: PLACES }, () => ask(1));
    await Promise.all(first.map((f) => f.has));
    const fifth = ask(1);
    await vi.waitFor(() => expect(fifth.run.state).toBe('waits'));
    first[2]!.run.giveBack();
    await fifth.has;
  });

  it('gives a full run all places before the small ones that came after it', async () => {
    const small = ask(1);
    await small.has;
    const full = ask(PLACES);
    await vi.waitFor(() => expect(full.run.state).toBe('waits'));
    const later = ask(1);
    await vi.waitFor(() => expect(later.run.state).toBe('waits'));
    small.run.giveBack();
    await full.has;
    expect(later.run.state).toBe('waits');
    full.run.giveBack();
    await later.has;
  });

  it('counts a named place as held only while the process that named it holds it', async () => {
    const giveBack = await takePlaces(1, folder, () => {});
    const [name] = giveBack.names;
    expect(isHeld(name, folder)).toBe(true);
    const ended = spawnSync(process.execPath, ['--version']).pid;
    for (const wrong of ['', undefined, path.join(folder, 'place1'), `${ended}:place1`, `${process.pid}:place2`]) expect(isHeld(wrong, folder), wrong).toBe(false);
    giveBack();
    expect(isHeld(name, folder)).toBe(false);
  });

  it('has the place of a killed run again', async () => {
    const helper = new URL('./helpers/places.ts', import.meta.url).href;
    const code = `const { takePlaces } = await import(${JSON.stringify(helper)}); await takePlaces(${PLACES}, ${JSON.stringify(folder)}, () => {}); console.log('has'); setInterval(() => {}, 1000);`;
    const holder = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
    await once(holder.stdout, 'data');
    const next = ask(1);
    await vi.waitFor(() => expect(next.run.state).toBe('waits'));
    holder.kill('SIGKILL');
    await next.has;
  });
});
