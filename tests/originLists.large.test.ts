import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { combineWorld, type CombineWorld, type SeedPost } from './helpers/combineWorld.js';
import { key } from './helpers/mergeWorld.js';
import { appOf } from './helpers/appOf.js';

/** Lists of posts with an origin, of two collections of 8,000 posts each, on a file (#162). */

let w: CombineWorld;
beforeAll(async () => {
  w = await combineWorld(async () => {
    const { registerSelections } = await import('../src/server/selections/routes.js');
    const { registerCombine } = await import('../src/server/combined/routes.js');
    return appOf(registerSelections, registerCombine);
  });
});
afterAll(() => w.close());

const WORDS = 'harbour council dredging budget pier crane ferry storm tide signal quay pilot cargo wharf berth anchor'.split(' ');
/** Texts that aren't near one another. */
const textOf = (n: number) => Array.from({ length: 40 }, (_, i) => WORDS[(n * (i + 3) + i * i) % WORDS.length]! + ((n * 31 + i) % 97)).join(' ');
const posts = (first: number): SeedPost[] => Array.from({ length: 8000 }, (_, i) => ({ channel: String(1 + ((first + i) % 40)), msgId: first + i, text: textOf(first + i) }));

/** Processor time, as the machine is shared. */
async function get(label: string, url: string) {
  const cpu = process.cpuUsage();
  const started = performance.now();
  const res = await w.call('GET', url);
  const used = process.cpuUsage(cpu);
  const cpuMs = (used.user + used.system) / 1000;
  console.log(`${label}: ${Math.round(performance.now() - started)} ms wall, ${Math.round(cpuMs)} ms processor`);
  expect(res.status).toBe(200);
  return { body: res.body, cpuMs };
}

describe('lists of 2 × 8,000 posts', () => {
  it('lists, filters and counts by origin, each quickly', { timeout: 300_000 }, async () => {
    const project = w.project();
    const lists = [posts(0), posts(8000)];
    const [a, b] = lists.map((list, i) => w.collection(project, { posts: list })) as [string, string];
    const [first, second] = [a, b].map((id, i) => w.select(id, i ? 'b' : 'a', { kept: lists[i]!.filter((p) => p.msgId % 2 === 0).map(key) })) as [string, string];
    const combined = await w.combine(first, second, 'either');
    // A selection of the merged collection, with repeats to find.
    const all = lists.flat().map(key);
    const repeats = all.filter((_, i) => i % 10 === 0);
    const merged = w.select(combined.collectionId, 'c', { kept: all.filter((_, i) => i % 10 !== 0), repeats });

    for (const [what, id] of [['combined selection', combined.id], ['merged selection', merged]] as const) {
      // The first opening reads what later ones keep.
      await get(`${what}: first opening`, `/api/selections/${id}/posts`);
      const list = await get(`${what}: list and counts`, `/api/selections/${id}/posts`);
      const filtered = await get(`${what}: filtered by origin`, `/api/selections/${id}/posts?origin=1&stage=kept`);
      const searched = await get(`${what}: filtered and searched`, `/api/selections/${id}/posts?origin=1&q=harbour1`);
      expect(list.body.counts.origins.slice(0, 2).map((o: any) => o.count > 0)).toEqual([true, true]);
      for (const one of [list, filtered, searched]) expect(one.cpuMs).toBeLessThan(300);
    }
  });
});
