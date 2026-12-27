import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { combineWorld, type CombineWorld } from './helpers/combineWorld.js';
import { unzip } from './helpers/unzip.js';
import { digestOrigins } from '../src/server/pipeline/digestOrigins.js';
import { digestOriginWords } from '../src/shared/originWords.js';
import { appOf } from './helpers/appOf.js';

/** How many posts of each side the digest of a combined selection had before it (#162). */

let w: CombineWorld;
beforeAll(async () => {
  w = await combineWorld(async () => {
    const { registerAnalyses } = await import('../src/server/analyses/routes.js');
    const { registerDigests } = await import('../src/server/analyses/digestRoutes.js');
    const { registerExport } = await import('../src/server/export/routes.js');
    const { registerCombine } = await import('../src/server/combined/routes.js');
    return appOf(registerAnalyses, registerDigests, registerExport, registerCombine);
  });
});
afterAll(() => w.close());

const posts = (channel: string, ...ids: number[]) => ids.map((msgId) => ({ channel, msgId, text: `Post ${channel}/${msgId} says the northern pier stays closed for the whole week.` }));

async function digestOf(selectionId: string) {
  const started = await w.call('POST', `/api/selections/${selectionId}/digests`, {});
  const run = await w.waitRun(started.body.runId);
  expect(run.status, run.error ?? undefined).toBe('done');
  return (await w.call('GET', `/api/digests/${run.digestId}`)).body.digest;
}

describe('the digest of a combined selection', () => {
  it('says for each side how many posts were in the writer’s input and cited, also in its note', async () => {
    const project = w.project();
    const collection = w.collection(project, { posts: [...posts('1', 1, 2), ...posts('2', 1)] });
    const first = w.select(collection, 'fuel', { kept: ['1:1', '1:2'] });
    const second = w.select(collection, 'ships', { kept: ['1:2', '2:1'] });
    const digest = await digestOf((await w.combine(first, second, 'either')).id);
    const origins = digest.meta.origins;
    expect(origins.names).toEqual(['A', 'B']);
    expect(origins.posts.map((p: any) => [p.full, p.gists, p.leftOut, p.unread])).toEqual([[2, 0, 0, 0], [2, 0, 0, 0]]);
    const cited = new Set<string>(JSON.stringify(digest.doc).match(/"postId":"[^"]+"/g) ?? []);
    expect(Math.max(...origins.posts.map((p: any) => p.cited))).toBeLessThanOrEqual(cited.size + 2);
    const file = unzip((await w.app.inject({ method: 'GET', url: `/api/digests/${digest.id}/export` })).rawPayload);
    const all = Object.values(file).join().replace(/\\/g, '');
    expect(all).toContain(digestOriginWords(origins.posts[0]));
  });

  it('records nothing of origins for any other selection', async () => {
    const project = w.project();
    const collection = w.collection(project, { posts: posts('1', 1) });
    const digest = await digestOf(w.select(collection, 'a', { kept: ['1:1'] }));
    expect(digest.meta.origins).toBeUndefined();
  });
});

describe('the counts of a digest’s origins', () => {
  it('tells full posts, gists, those left out for room, those not read and those cited apart', () => {
    const places = new Map([['a', [0]], ['b', [0]], ['c', [1]], ['d', [0, 1]], ['e', [1]]]);
    const counts = digestOrigins(2, places, { read: ['a', 'b', 'c', 'd'], full: ['a', 'd'], gists: ['c'], cited: ['d', 'c'] });
    expect(counts).toEqual([
      { full: 2, gists: 0, leftOut: 1, unread: 0, cited: 1 },
      { full: 1, gists: 1, leftOut: 0, unread: 1, cited: 2 },
    ]);
    expect(digestOriginWords(counts[1]!)).toBe('1 post in full · 1 as a gist · 0 left out for room · 1 not read · 2 cited');
  });
});
