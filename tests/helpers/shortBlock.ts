import fs from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { expect } from 'vitest';
import { combineWorld, type CombineWorld } from './combineWorld.js';

const DISK_IN_MEMORY = '/dev/shm';

/**
 * `combineWorld` with its database on a disk in memory, where the machine has one (GitHub's Linux).
 * One of 24 machines of GitHub was over a limit in all its tries: it mostly waited, probably for its
 * disk, and trying again doesn't help there. What this gives up: a server that waits for the disk
 * itself isn't seen here (#97). `build` is that of `combineWorld`.
 */
export async function combineWorldInMemory(build: () => Promise<FastifyInstance>): Promise<CombineWorld> {
  const before = process.env.TMPDIR;
  const putBack = () => {
    if (before === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = before;
  };
  // The world makes its folder in os.tmpdir(), which reads TMPDIR at each call. It stays set until
  // `close`, as it was when the limits were measured.
  if (fs.existsSync(DISK_IN_MEMORY)) process.env.TMPDIR = DISK_IN_MEMORY;
  try {
    const w = await combineWorld(build);
    console.log(`database: ${w.db.getDb().prepare('PRAGMA database_list').get()!.file}`);
    return { ...w, close: () => w.close().finally(putBack) };
  } catch (err) {
    putBack();
    throw err;
  }
}

/**
 * Tries again while the longest block is at or over the limit, and passes at the first try under it:
 * a machine that is held up itself is slow once, slow code is slow every time (#97).
 * `attempt` gets the number of the try, from 1. It measures, logs and checks its own work, so work
 * that fails or counts wrongly is red at once and isn't tried again.
 */
export async function expectShortBlock(limitMs: number, tries: number, attempt: (n: number) => Promise<number>): Promise<void> {
  const blocks: number[] = [];
  do blocks.push(await attempt(blocks.length + 1));
  while (blocks.at(-1)! >= limitMs && blocks.length < tries);
  expect(blocks.at(-1), `the longest block of each try: ${blocks.map(Math.round).join(', ')} ms`).toBeLessThan(limitMs);
}
