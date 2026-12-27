import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { combineWorld, keyOfPost, type CombineWorld } from './helpers/combineWorld.js';
import { fakeGateway } from './helpers/fakeGateway.js';
import { appOf } from './helpers/appOf.js';

/** The origin of a post in lists: of a combined selection and of a merged collection (#162). */

let w: CombineWorld;
const gateway = fakeGateway();

beforeAll(async () => {
  gateway.install();
  w = await combineWorld(async () => {
    const { registerCollections } = await import('../src/server/api/collections.js');
    const { registerSelections } = await import('../src/server/selections/routes.js');
    const { registerCombine } = await import('../src/server/combined/routes.js');
    const { registerMerge } = await import('../src/server/combine/routes.js');
    return appOf(registerCollections, registerSelections, registerCombine, registerMerge);
  });
});
afterAll(() => w.close());

const posts = (channel: string, ...ids: number[]) => ids.map((msgId) => ({ channel, msgId, text: `Post ${channel}/${msgId} about the harbour.` }));

const list = async (url: string) => (await w.call('GET', url)).body;
const byKey = (page: any) => Object.fromEntries(page.posts.map((p: any) => [keyOfPost(p), p.origins ?? []]));
const countsOf = (page: any) => page.counts.origins?.map((o: any) => [o.value, o.name, o.count]);

describe('a combined selection', () => {
  let id: string;
  beforeAll(async () => {
    const project = w.project();
    const collection = w.collection(project, { posts: posts('1', 1, 2, 3, 4, 5) });
    const fuel = w.select(collection, 'fuel', { kept: ['1:1', '1:2', '1:5'] });
    const ships = w.select(collection, 'ships', { kept: ['1:2', '1:3', '1:5'] });
    id = (await w.combine(fuel, ships, 'either')).id;
  });

  it('counts a post under each origin it has, and those of no origin as none', async () => {
    const page = await list(`/api/selections/${id}/posts`);
    expect(countsOf(page)).toEqual([['0', 'A', 3], ['1', 'B', 3], ['none', 'none', 1]]);
  });

  it('finds a post under each of its origins, together with the other filters', async () => {
    expect(Object.keys(byKey(await list(`/api/selections/${id}/posts?origin=0`))).sort()).toEqual(['1:1', '1:2', '1:5']);
    expect(Object.keys(byKey(await list(`/api/selections/${id}/posts?origin=1`))).sort()).toEqual(['1:2', '1:3', '1:5']);
    expect(Object.keys(byKey(await list(`/api/selections/${id}/posts?origin=none`)))).toEqual(['1:4']);
    expect(Object.keys(byKey(await list(`/api/selections/${id}/posts?origin=1&q=1%2F3`)))).toEqual(['1:3']);
    const kept = await list(`/api/selections/${id}/posts?origin=none&stage=kept`);
    expect([kept.total, kept.counts.stages.droppedByJev]).toEqual([0, 1]);
    // The choice of origin doesn't narrow its own counts.
    expect(countsOf(await list(`/api/selections/${id}/posts?origin=0`))).toEqual([['0', 'A', 3], ['1', 'B', 3], ['none', 'none', 1]]);
    expect(countsOf(await list(`/api/selections/${id}/posts?stage=dropped_jev`))).toEqual([['0', 'A', 0], ['1', 'B', 0], ['none', 'none', 1]]);
  });
});

describe('a merged collection', () => {
  let merged: string;
  let selection: string;
  beforeAll(async () => {
    const project = w.project();
    const north = w.collection(project, { posts: [...posts('1', 1, 2), ...posts('2', 1)] });
    const south = w.collection(project, { posts: [...posts('2', 1), ...posts('3', 1)] });
    merged = await w.merge(project, [[north, 'North'], [south, 'South']]);
    selection = w.select(merged, 'fuel', { kept: ['1:1', '2:1', '3:1'] });
  });

  for (const [what, url] of [['its posts', () => `/api/collections/${merged}/posts`], ['a selection of it', () => `/api/selections/${selection}/posts`]] as const) {
    it(`filters ${what} by the part, a post of both under each`, async () => {
      const page = await list(url());
      expect(countsOf(page)).toEqual([['0', 'North', 3], ['1', 'South', 2]]);
      expect(byKey(page)['2:1']).toEqual(['North', 'South']);
      expect(Object.keys(byKey(await list(`${url()}?origin=1`))).sort()).toEqual(['2:1', '3:1']);
    });
  }
});

describe('an ordinary selection', () => {
  it('sends nothing of an origin, and takes no such filter for one', async () => {
    const project = w.project();
    const collection = w.collection(project, { posts: posts('1', 1) });
    const page = await list(`/api/selections/${w.select(collection, 'fuel', { kept: ['1:1'] })}/posts`);
    expect(page.counts.origins).toBeUndefined();
    expect(page.posts[0].origins).toBeUndefined();
  });

  it('refuses a filter that names no origin', async () => {
    const project = w.project();
    const collection = w.collection(project, { posts: posts('1', 1) });
    const res = await w.call('GET', `/api/collections/${collection}/posts?origin=nobody`);
    expect(res.status).toBe(400);
  });
});
