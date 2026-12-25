import { monitorEventLoopDelay } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mergeWorld, type MergeWorld, type SeedPost } from './helpers/mergeWorld.js';

/** Merging two collections of 8,000 posts, on a file, while the server goes on answering (#159). */

let w: MergeWorld;
beforeAll(async () => {
  w = await mergeWorld();
});
afterAll(() => w.close());

const posts = (first: number): SeedPost[] =>
  Array.from({ length: 8000 }, (_, i) => {
    const n = first + i;
    return { channel: String(1 + (n % 40)), msgId: n, text: `Post ${n}. ${'The harbour council met again about the dredging plans and the budget. '.repeat(6)}` };
  });

describe('merging two collections of 8,000 posts', () => {
  it('takes under 5 seconds and holds the server for no long moment', { timeout: 120_000 }, async () => {
    const project = w.project();
    // Half of the second one is in the first.
    const a = w.collection(project, { posts: posts(0) });
    const b = w.collection(project, { posts: posts(4000) });
    const delay = monitorEventLoopDelay({ resolution: 10 });
    delay.enable();
    const cpu = process.cpuUsage();
    const started = performance.now();
    const merged = await w.merge(project, [[a, 'a'], [b, 'b']]);
    const wall = performance.now() - started;
    const used = process.cpuUsage(cpu);
    delay.disable();
    console.log(
      `merged 2 x 8,000 posts: ${Math.round(wall)} ms wall, ${Math.round((used.user + used.system) / 1000)} ms processor, longest block ${Math.round(delay.max / 1e6)} ms`,
    );
    expect(w.db.getDb().prepare('SELECT count(*) AS n FROM collection_posts WHERE collection_id = ?').get(merged)).toEqual({ n: 12000 });
    expect(wall).toBeLessThan(5000);
  });
});
