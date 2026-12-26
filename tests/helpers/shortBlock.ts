import fs from 'node:fs';
import { expect } from 'vitest';
import { combineWorld, type CombineWorld } from './combineWorld.js';

const DISK_IN_MEMORY = '/dev/shm';

/**
 * `combineWorld` with its database on a disk in memory, where the machine has one (GitHub's Linux).
 * A server that waited for GitHub's disk was over every limit, so it goes. What this gives up: a
 * server that waits for the disk itself isn't seen here; on these machines the disk's own waits
 * reached more than eight times the limit (#97).
 */
export async function combineWorldInMemory(): Promise<CombineWorld> {
  const before = process.env.TMPDIR;
  // The world makes its folder in os.tmpdir(), which reads TMPDIR at each call.
  if (fs.existsSync(DISK_IN_MEMORY)) process.env.TMPDIR = DISK_IN_MEMORY;
  const w = await combineWorld();
  console.log(`database: ${w.db.getDb().prepare('PRAGMA database_list').get()!.file}`);
  const close = async () => {
    await w.close();
    if (before === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = before;
  };
  return { ...w, close };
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
