/**
 * One limit for all test runs on this machine, whatever command starts them. A run takes one of 4 places and
 * at most 2 processes, and waits while there is none. A run of all files takes all 4 places and as many
 * processes as vitest likes. VITEST_MAX_FORKS and options like it change none of that. GitHub is left out:
 * there a run has the machine to itself.
 *
 * A place is a SQLite file that a run has locked. The system gives the lock back when the process ends, killed
 * or not, so nobody has to find out whether a holder is still alive.
 *
 * A command that starts vitest many times holds a place itself and names it in DIGESTGRAM_TEST_PLACE: the limit in
 * vitest then stands back, instead of counting each start as one more run (`new-tests`, #251).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Plugin } from 'vite';
import type { TestSpecification, Vitest, VitestPluginContext } from 'vitest/node';

export const PLACES = 4;
export const PROCESSES = 2;
const SQLITE_BUSY = 5;

/** The same for every checkout. Not the TMPDIR of the shell: agents on one machine can each have their own. */
export const FOLDER = path.join(process.platform === 'win32' ? os.tmpdir() : '/tmp', `digestgram-tests-${os.userInfo().username}`);

function lock(file: string): DatabaseSync | null {
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout = 0; BEGIN EXCLUSIVE');
    return db;
  } catch (err) {
    db.close();
    if ((err as { errcode?: number }).errcode === SQLITE_BUSY) return null;
    throw err;
  }
}

/**
 * Whether the process that named this place (`<process id>:<place>`) still runs and the place is locked. The process
 * counts because a name left in a shell would otherwise switch the limit off whenever another run has that place.
 */
export function isHeld(name: string | undefined, folder: string): boolean {
  const [, holder, place] = /^([1-9]\d*):(place\d)$/.exec(name ?? '') ?? [];
  if (!holder || !place) return false;
  try {
    process.kill(Number(holder), 0);
    const free = lock(path.join(folder, place));
    free?.close();
    return !free;
  } catch {
    return false;
  }
}

/**
 * Waits for `count` places and returns what gives them back, with their names for DIGESTGRAM_TEST_PLACE. `waiting` is
 * called once, if there is a wait.
 */
export async function takePlaces(count: number, folder: string, waiting: () => void): Promise<(() => void) & { names: string[] }> {
  fs.mkdirSync(folder, { recursive: true });
  let told = false;
  const oneOf = async (names: string[]) => {
    for (;;) {
      for (const name of names) {
        const locked = lock(path.join(folder, name));
        if (locked) return { locked, name };
      }
      if (!told) waiting();
      told = true;
      await sleep(250);
    }
  };
  // Only one run at a time is at the door and takes places. So a full run gets its 4 although others keep
  // coming, and two full runs never hold 2 each.
  const door = await oneOf(['door']);
  const held: Awaited<ReturnType<typeof oneOf>>[] = [];
  try {
    while (held.length < count) held.push(await oneOf(Array.from({ length: PLACES }, (_, i) => `place${i + 1}`)));
  } finally {
    door.locked.close();
  }
  const names = held.map(({ name }) => `${process.pid}:${name}`);
  return Object.assign(() => held.splice(0).forEach(({ locked }) => locked.close()), { names });
}

export function testPlaces(): Plugin {
  return {
    name: 'digestgram:test-places',
    // vitest brings its own vite, so this hook of vitest is not in the type of a plugin.
    ...{ configureVitest: ({ vitest }: VitestPluginContext) => limit(vitest) },
  };
}

function limit(vitest: Vitest): void {
  if (process.env.GITHUB_ACTIONS || isHeld(process.env.DIGESTGRAM_TEST_PLACE, FOLDER)) return;
  const allow = (most: number | undefined) => {
    const { forks, threads, vmForks, vmThreads } = vitest.config.poolOptions ?? {};
    const processes = { maxForks: most, minForks: undefined };
    const workers = { maxThreads: most, minThreads: undefined };
    vitest.config.poolOptions = {
      forks: { ...forks, ...processes },
      vmForks: { ...vmForks, ...processes },
      threads: { ...threads, ...workers },
      vmThreads: { ...vmThreads, ...workers },
    };
  };
  allow(PROCESSES);
  let full: boolean | undefined;
  const take = async (specs: readonly TestSpecification[]) => {
    // In watch mode vitest keeps the processes of its first run, so the later ones need the same places.
    full ??= specs.length >= (await vitest.globTestSpecifications()).length;
    if (full) allow(undefined);
    const began = Date.now();
    let waited = false;
    try {
      const giveBack = await takePlaces(full ? PLACES : 1, FOLDER, () => {
        waited = true;
        console.error(`${full ? 'Waiting until no other test run is on this machine' : `Waiting for one of the ${PLACES} places for test runs on this machine`}. Who holds them: lsof ${FOLDER}/*`);
      });
      if (waited) console.error(`Waited ${Math.round((Date.now() - began) / 1000)} s for the other test runs. The duration below includes it.`);
      return giveBack;
    } catch (err) {
      // Such as in a sandbox that keeps the run out of the folder.
      console.error(`This test run can't share the machine with others, because ${FOLDER} can't be used: ${(err as Error).message}`);
      return () => {};
    }
  };
  // In watch mode a file saved while a run waits starts the next one beside it. They share their places.
  let runs = 0;
  let places: Promise<() => void> | undefined;
  // As a reporter, which vitest waits for before it starts the first process. Added here, because a
  // --reporter on the command line replaces those of the config.
  vitest.config.reporters.push({
    async onTestRunStart(specs: readonly TestSpecification[]) {
      runs++;
      if (specs.length > 0) await (places ??= take(specs));
    },
    async onTestRunEnd() {
      if (--runs > 0) return;
      const giveBack = await places;
      places = undefined;
      giveBack?.();
    },
  });
}
