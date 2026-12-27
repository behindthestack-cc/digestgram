import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { at, key, mergeWorld, random, type MergeWorld, type SeedPost, type Spec } from './helpers/mergeWorld.js';
import { appOf } from './helpers/appOf.js';

/** Merged collections against plain sets of keys (#159). */

let w: MergeWorld;
const requests: string[] = [];

beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: unknown) => {
    requests.push(String(url));
    throw new Error('a merge asks nothing outside');
  });
  w = await mergeWorld(async () => {
    const { registerCollections } = await import('../src/server/api/collections.js');
    const { registerMerge } = await import('../src/server/combine/routes.js');
    const { registerDeletion } = await import('../src/server/api/deletion.js');
    return appOf(registerCollections, registerMerge, registerDeletion);
  });
});
afterAll(() => w.close());

/** Posts of a small pool of keys, so that collections overlap; some texts differ from walk to walk. */
function generate(next: (n: number) => number, side: number, pool = 6): Spec {
  const posts = new Map<string, SeedPost>();
  for (let i = 0; i < 4 + next(10); i++) {
    const channel = String(1 + next(pool));
    const msgId = 1 + next(6);
    const edited = next(5) === 0;
    posts.set(`${channel}:${msgId}`, { channel, msgId, text: `Post ${channel}/${msgId}${edited ? ` edited by ${side}` : ''}`, views: side });
  }
  return { posts: [...posts.values()], readAt: at(next(5)) };
}

interface Truth {
  /** Each key with its origins' short names, the texts that were read of it, and those of its latest reading. */
  posts: Map<string, { origins: Set<string>; texts: Set<string>; readAt: string; latest: Set<string> }>;
  channels: Set<string>;
}

const truthOf = (spec: Spec, name: string): Truth => ({
  posts: new Map(spec.posts.map((p) => [key(p), { origins: new Set([name]), texts: new Set([p.text]), readAt: spec.readAt!, latest: new Set([p.text]) }])),
  channels: new Set(spec.posts.map((p) => p.channel)),
});

function union(parts: { truth: Truth; name: string }[]): Truth {
  const out: Truth = { posts: new Map(), channels: new Set() };
  for (const { truth, name } of parts) {
    for (const c of truth.channels) out.channels.add(c);
    for (const [k, p] of truth.posts) {
      const known = out.posts.get(k);
      if (!known) out.posts.set(k, { origins: new Set([name]), texts: new Set(p.texts), readAt: p.readAt, latest: new Set(p.latest) });
      else {
        known.origins.add(name);
        p.texts.forEach((t) => known.texts.add(t));
        if (p.readAt > known.readAt) Object.assign(known, { readAt: p.readAt, latest: new Set(p.latest) });
        else if (p.readAt === known.readAt) p.latest.forEach((t) => known.latest.add(t));
      }
    }
  }
  return out;
}

async function holds(id: string, truth: Truth) {
  const posts = await w.postsOf(id);
  expect(posts.map(key).sort()).toEqual([...truth.posts.keys()].sort());
  for (const post of posts) {
    const t = truth.posts.get(key(post))!;
    expect(post.origins.sort(), key(post)).toEqual([...t.origins].sort());
    expect(Boolean(post.edited), `edited ${key(post)}`).toBe(t.texts.size > 1);
    // Two walks that ended at the same time: either text may stand.
    expect(t.latest, `text ${key(post)}`).toContain(post.text);
  }
  expect((await w.channelsOf(id)).map((c) => c.tgId).sort()).toEqual([...truth.channels].sort());
}

const parts = (n: number) => Array.from({ length: n }, (_, i) => `side ${i + 1}`);

describe('the posts and channels of a merged collection', () => {
  it.each([2, 3, 5])('are those of plain sets, each once with its origins: %i parts, many seeds', async (n) => {
    for (let seed = 1; seed <= 8; seed++) {
      const next = random(seed * 100 + n);
      const project = w.project();
      const made = parts(n).map((name, i) => {
        const spec = generate(next, i);
        return { name, spec, id: w.collection(project, spec), truth: truthOf(spec, name) };
      });
      const merged = await w.merge(project, made.map((p) => [p.id, p.name]));
      await holds(merged, union(made));
    }
  });

  it('are the union also when the parts have nothing in common', async () => {
    const project = w.project();
    const made = parts(3).map((name, i) => {
      const spec: Spec = { posts: [1, 2].map((m) => ({ channel: String(10 * i + m), msgId: m, text: `${name} ${m}` })), readAt: at(i) };
      return { name, spec, id: w.collection(project, spec), truth: truthOf(spec, name) };
    });
    const id = await w.merge(project, made.map((p) => [p.id, p.name]));
    await holds(id, union(made));
    expect((await w.detail(id)).merged.postsInSeveral).toBe(0);
  });

  it('keep the origins when a part is itself merged, however many times, and after deletions', async () => {
    for (let seed = 1; seed <= 6; seed++) {
      const next = random(seed * 7);
      const project = w.project();
      const [a, b, c] = ['A', 'B', 'C'].map((name, i) => {
        const spec = generate(next, i, 4);
        return { name, spec, id: w.collection(project, spec), truth: truthOf(spec, name) };
      });
      const before = w.rowsOf([a!.id, b!.id, c!.id]);
      const ab = await w.merge(project, [[a!.id, 'A'], [b!.id, 'B']]);
      const truthAb = union([a!, b!]);
      await holds(ab, truthAb);
      const abRows = w.rowsOf([ab]);
      // A next to the merge that already holds A: its posts have both origins.
      const nested = await w.merge(project, [[ab, 'both'], [c!.id, 'C'], [a!.id, 'A again']]);
      const truth = union([{ name: 'both', truth: truthAb }, c!, { name: 'A again', truth: a!.truth }]);
      await holds(nested, truth);
      expect(w.rowsOf([a!.id, b!.id, c!.id])).toEqual(before);
      expect(w.rowsOf([ab])).toEqual(abRows);
      // Without any of the originals, and then without the merge in between, the last one stands.
      await w.remove('collections', a!.id);
      await w.remove('collections', b!.id);
      await w.remove('collections', c!.id);
      await holds(ab, truthAb);
      await w.remove('collections', ab);
      await holds(nested, truth);
      expect((await w.detail(nested)).merged.parts.map((p: any) => [p.shortName, p.exists, p.inside])).toEqual([
        ['both', false, ['A', 'B']],
        ['C', false, []],
        ['A again', false, []],
      ]);
      await w.remove('collections', nested);
      expect(w.db.getDb().prepare('SELECT count(*) AS n FROM collection_parts WHERE collection_id = ?').get(nested)).toEqual({ n: 0 });
    }
  });

  it('lets the originals stay as they are when the result is deleted', async () => {
    const project = w.project();
    const next = random(5);
    const ids = [w.collection(project, generate(next, 0)), w.collection(project, generate(next, 1))];
    const before = w.rowsOf(ids);
    const merged = await w.merge(project, [[ids[0]!, 'x'], [ids[1]!, 'y']]);
    expect(w.rowsOf(ids)).toEqual(before);
    await w.remove('collections', merged);
    expect(w.rowsOf(ids)).toEqual(before);
    for (const [table, column, of] of [
      ['part_channels', 'part_id', 'collection_parts'],
      ['part_edges', 'part_id', 'collection_parts'],
      ['merged_posts', 'post_id', 'collection_posts'],
      ['post_origins', 'post_id', 'collection_posts'],
    ]) {
      expect(w.db.getDb().prepare(`SELECT count(*) AS n FROM ${table} WHERE ${column} NOT IN (SELECT id FROM ${of})`).get(), table).toEqual({ n: 0 });
    }
  });

  it('takes the later reading as a whole row, and marks only a differing text as edited', async () => {
    const project = w.project();
    const post = (views: number, text = 'The tide was high.'): Spec => ({ posts: [{ channel: '1', msgId: 1, text, views }] });
    const early = w.collection(project, { ...post(5), readAt: at(0) });
    const late = w.collection(project, { ...post(900), readAt: at(1) });
    const counts = await w.merge(project, [[late, 'late'], [early, 'early']]);
    const [same] = await w.postsOf(counts);
    expect([same.views, same.edited, same.origins]).toEqual([900, undefined, ['late', 'early']]);
    const rewritten = w.collection(project, { ...post(2, 'The tide was low.'), readAt: at(2) });
    const texts = await w.merge(project, [[early, 'early'], [rewritten, 'rewritten']]);
    const [edited] = await w.postsOf(texts);
    expect([edited.text, edited.views, edited.edited]).toEqual(['The tide was low.', 2, true]);
    // The time that decides is that of the walk the stored version came from, not when the merge was made.
    const again = await w.merge(project, [[counts, 'first'], [rewritten, 'second']]);
    expect((await w.postsOf(again))[0].text).toBe('The tide was low.');
    const older = await w.merge(project, [[again, 'first'], [late, 'second']]);
    const [kept] = await w.postsOf(older);
    expect([kept.text, kept.edited]).toEqual(['The tide was low.', true]);
  });

  it('asked no model and no Telegram', () => {
    expect(requests).toEqual([]);
  });
});
