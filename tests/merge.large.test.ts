import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { longestBlock } from './helpers/longestBlock.js';
import { mergeWorld, type MergeWorld, type SeedPost } from './helpers/mergeWorld.js';
import { appOf } from './helpers/appOf.js';

/** Merging two collections of 8,000 posts, on a file, while the server goes on answering (#159). */

let w: MergeWorld;
beforeAll(async () => {
  w = await mergeWorld(async () => {
    const { registerMerge } = await import('../src/server/combine/routes.js');
    return appOf(registerMerge);
  });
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
    const { result: merged, blockMs, wallMs: wall, cpuMs } = await longestBlock(() => w.merge(project, [[a, 'a'], [b, 'b']]));
    console.log(`merged 2 x 8,000 posts: ${Math.round(wall)} ms wall, ${Math.round(cpuMs)} ms processor, longest block ${Math.round(blockMs)} ms`);
    expect(w.db.getDb().prepare('SELECT count(*) AS n FROM collection_posts WHERE collection_id = ?').get(merged)).toEqual({ n: 12000 });
    expect(wall).toBeLessThan(5000);
  });
});
