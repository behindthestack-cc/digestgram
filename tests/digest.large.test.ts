import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { combineWorld, type CombineWorld, type SeedPost } from './helpers/combineWorld.js';
import { longestBlock } from './helpers/longestBlock.js';
import { key } from './helpers/mergeWorld.js';

/** A digest of a large collection, on a file, while the server goes on answering (#166). */

let w: CombineWorld;
beforeAll(async () => {
  w = await combineWorld();
  // A model takes its time, and the server answers others meanwhile; a fake that answers at once
  // would join the whole job to one block.
  const llm = await import('../src/server/llm.js');
  const fake = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    await sleep(20);
    return fake(opts);
  });
});
afterAll(() => w.close());

const posts: SeedPost[] = Array.from({ length: 30_000 }, (_, i) => ({
  channel: String(1 + (i % 40)),
  msgId: i,
  text: `Post ${i}. ${'The harbour council met again about the dredging plans and the budget. '.repeat(6)}`,
}));

// Each limit is at least 3 times what GitHub's machines measure (61 to 90 ms and 113 ms).
const SELECTIONS = [
  { surviving: 2000, every: 15, limitMs: 260 }, // at most half of what they measured before
  // Read in one go the survivors blocked for 318 ms on a fast machine of GitHub's and 711 ms on a Mac.
  { surviving: 30_000, every: 1, limitMs: 350 },
];

describe.each(SELECTIONS)('a digest of 30,000 posts, $surviving of them surviving', ({ surviving, every, limitMs }) => {
  it('starts and is stored without holding the server for long', { timeout: 120_000 }, async () => {
    const selection = w.select(w.collection(w.project(), { posts }), 'a', { kept: posts.filter((p) => p.msgId % every === 0).map(key) });

    const { result: run, blockMs, wallMs, cpuMs } = await longestBlock(async () => {
      const started = await w.call('POST', `/api/selections/${selection}/digests`, {});
      return w.waitRun(started.body.runId);
    });

    console.log(`digest of 30,000 posts, ${surviving} surviving: ${Math.round(wallMs)} ms wall, ${Math.round(cpuMs)} ms processor, longest block ${Math.round(blockMs)} ms`);
    expect(run.status, run.error ?? undefined).toBe('done');
    expect(run.stats.funnel).toMatchObject({ postsFetched: 30_000, postsAfterPrefilter: 30_000, postsAfterJev: surviving });
    expect(blockMs, `the longest block was ${Math.round(blockMs)} ms`).toBeLessThan(limitMs);
  });
});
