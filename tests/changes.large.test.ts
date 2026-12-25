import { monitorEventLoopDelay } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { at, mergeWorld, type MergeWorld, type SeedPost } from './helpers/mergeWorld.js';

/** Comparing two collections of 8,000 posts, on a file, while the server goes on answering (#163). */

let w: MergeWorld;
beforeAll(async () => {
  w = await mergeWorld();
});
afterAll(() => w.close());

/** `edit`: every twentieth post has another text the second time. */
const posts = (first: number, edit = false): SeedPost[] =>
  Array.from({ length: 8000 }, (_, i) => {
    const n = first + i;
    const tail = edit && n % 20 === 0 ? ' It was put off.' : '';
    return { channel: String(1 + (n % 40)), msgId: n + 1, text: `Post ${n}. ${'The harbour council met again about the dredging plans and the budget. '.repeat(6)}${tail}` };
  });

describe('comparing two collections of 8,000 posts', () => {
  it('takes under 1 second of processor time, for the page and for a group’s list, and holds the server for no long moment', { timeout: 120_000 }, async () => {
    const project = w.project();
    const a = w.collection(project, { posts: posts(0), hours: 48 });
    const b = w.collection(project, { posts: posts(1000, true), readAt: at(1), hours: 72 });
    const { setRefreshOf } = await import('../src/server/db/refreshLine.js');
    setRefreshOf('collection', b, { id: a, name: 'The first reading', readAt: at(0), sameChannels: false } as never);
    for (const url of [`/api/changes/${a}/${b}`, `/api/changes/${a}/${b}/posts?group=edited`]) {
      const delay = monitorEventLoopDelay({ resolution: 10 });
      delay.enable();
      const cpu = process.cpuUsage();
      const started = performance.now();
      const res = await w.call('GET', url);
      const wall = performance.now() - started;
      const used = process.cpuUsage(cpu);
      delay.disable();
      const processor = (used.user + used.system) / 1000;
      console.log(
        `${url.includes('group') ? 'one group' : 'compared'} 2 x 8,000 posts: ${Math.round(wall)} ms wall, ${Math.round(processor)} ms processor, longest block ${Math.round(delay.max / 1e6)} ms`,
      );
      expect(res.status).toBe(200);
      if (!url.includes('group')) {
        const p = res.body.changes.posts;
        expect(p.edited).toBe(350);
        expect(p.same).toBe(6650);
      }
      expect(processor).toBeLessThan(1000);
      expect(delay.max / 1e6).toBeLessThan(250);
    }
  });
});
