import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CombineWorld, SeedPost } from './helpers/combineWorld.js';
import { longestBlock } from './helpers/longestBlock.js';
import { key } from './helpers/mergeWorld.js';
import { combineWorldInMemory, expectShortBlock } from './helpers/shortBlock.js';
import { appOf } from './helpers/appOf.js';

/** A digest of a large collection, on a file, while the server goes on answering (#166). */

let w: CombineWorld;
beforeAll(async () => {
  w = await combineWorldInMemory(async () => {
    const { registerAnalyses } = await import('../src/server/analyses/routes.js');
    return appOf(registerAnalyses);
  });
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

// Measured on GitHub's machines with the database in memory (#97). Before the fix the best of five tries was at least
// 289 and 354 ms. Today's code passed at the first try on all 12 machines, at most 65 and 168 ms.
const TRIES = 5;
const SELECTIONS = [
  { surviving: 2000, every: 15, limitMs: 150 },
  { surviving: 30_000, every: 1, limitMs: 230 },
];

describe.each(SELECTIONS)('a digest of 30,000 posts, $surviving of them surviving', ({ surviving, every, limitMs }) => {
  it('starts and is stored without holding the server for long', { timeout: 120_000 }, async () => {
    const selection = w.select(w.collection(w.project(), { posts }), 'a', { kept: posts.filter((p) => p.msgId % every === 0).map(key) });

    // A digest does the same work each time, so every try takes the same selection.
    await expectShortBlock(limitMs, TRIES, async (n) => {
      const { result: run, blockMs, wallMs, cpuMs } = await longestBlock(async () => {
        const started = await w.call('POST', `/api/selections/${selection}/digests`, {});
        return w.waitRun(started.body.runId);
      });

      console.log(`digest of 30,000 posts, ${surviving} surviving, try ${n}: ${Math.round(wallMs)} ms wall, ${Math.round(cpuMs)} ms processor, longest block ${Math.round(blockMs)} ms`);
      expect(run.status, run.error ?? undefined).toBe('done');
      expect(run.stats.funnel).toMatchObject({ postsFetched: 30_000, postsAfterPrefilter: 30_000, postsAfterJev: surviving });
      return blockMs;
    });
  });
});
