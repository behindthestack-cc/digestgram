import { monitorEventLoopDelay } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { combineWorld, type CombineWorld, type SeedPost } from './helpers/combineWorld.js';
import { key } from './helpers/mergeWorld.js';

/** Combining two selections of 8,000 posts each, on a file, while the server goes on answering (#160). */

let w: CombineWorld;
beforeAll(async () => {
  w = await combineWorld();
});
afterAll(() => w.close());

const posts = (first: number): SeedPost[] =>
  Array.from({ length: 8000 }, (_, i) => {
    const n = first + i;
    return { channel: String(1 + (n % 40)), msgId: n, text: `Post ${n}. ${'The harbour council met again about the dredging plans and the budget. '.repeat(6)}` };
  });

/** Wall and processor time of `work`, and the longest the event loop was held. */
async function measured<T>(label: string, work: () => Promise<T>): Promise<{ result: T; cpuMs: number }> {
  const delay = monitorEventLoopDelay({ resolution: 10 });
  delay.enable();
  const cpu = process.cpuUsage();
  const started = performance.now();
  const result = await work();
  const wall = performance.now() - started;
  const used = process.cpuUsage(cpu);
  delay.disable();
  const cpuMs = (used.user + used.system) / 1000;
  console.log(`${label}: ${Math.round(wall)} ms wall, ${Math.round(cpuMs)} ms processor, longest block ${Math.round(delay.max / 1e6)} ms`);
  return { result, cpuMs };
}

describe('combining two selections of 8,000 posts', () => {
  it('shows the sizes and makes the selection quickly', { timeout: 300_000 }, async () => {
    const project = w.project();
    const lists = [posts(0), posts(4000)];
    // Half of the posts of each are kept; a tenth have no answer.
    const [a, b] = lists.map((list, i) => {
      const id = w.collection(project, { posts: list });
      return w.select(id, i ? 'b' : 'a', {
        kept: list.filter((p) => p.msgId % 2 === 0).map(key),
        unanswered: list.filter((p) => p.msgId % 10 === 1).map(key),
      });
    }) as [string, string];

    const seen = await measured('preview across collections', () => w.preview(a, b));
    expect(seen.result.preview.sizes.either).toBe(6000);
    // Processor time: the machine is shared.
    expect(seen.cpuMs).toBeLessThan(1500);

    const first = await measured('combine with a merge', () => w.combine(a, b, 'either'));
    expect((await w.preview(a, b)).preview.merge.needed).toBe(false);
    const same = await measured('combine into the merged collection', () => w.combine(a, b, 'both'));
    expect(same.result.collectionId).toBe(first.result.collectionId);
    expect(same.cpuMs).toBeLessThan(5000);
  });
});
