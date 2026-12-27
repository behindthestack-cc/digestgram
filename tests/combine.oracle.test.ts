import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { combineWorld, keyOfPost, type CombineWorld, type Said } from './helpers/combineWorld.js';
import { at, key, random, type SeedPost, type Spec } from './helpers/mergeWorld.js';
import { appOf } from './helpers/appOf.js';

/** Combined selections against plain sets of post keys (#160). */

let w: CombineWorld;
let originsOfSelection: typeof import('../src/server/db/combined.js').originsOfSelection;
const requests: string[] = [];

beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: unknown) => {
    requests.push(String(url));
    throw new Error('combining asks nothing outside');
  });
  w = await combineWorld(async () => {
    const { registerSelections } = await import('../src/server/selections/routes.js');
    const { registerCombine } = await import('../src/server/combined/routes.js');
    const { registerMerge } = await import('../src/server/combine/routes.js');
    const { registerDeletion } = await import('../src/server/api/deletion.js');
    return appOf(registerSelections, registerCombine, registerMerge, registerDeletion);
  });
  ({ originsOfSelection } = await import('../src/server/db/combined.js'));
});
afterAll(() => w.close());

function generate(next: (n: number) => number, side: number, pool = 4): Spec {
  const posts = new Map<string, SeedPost>();
  for (let i = 0; i < 6 + next(12); i++) {
    const channel = String(1 + next(pool));
    const msgId = 1 + next(8);
    posts.set(`${channel}:${msgId}`, { channel, msgId, text: `Post ${channel}/${msgId}${next(5) === 0 ? ` as walk ${side} read it` : ''}` });
  }
  return { posts: [...posts.values()], readAt: at(next(5)) };
}

interface Truth {
  keys: Set<string>;
  kept: Set<string>;
  said: Said;
}

/** A judgement of each post: kept, left out, without an answer, dropped by the prefilter. */
function judge(next: (n: number) => number, keys: string[]): Truth {
  const said = { kept: [] as string[], unanswered: [] as string[], dropped: [] as string[], unjudged: [] as string[] };
  for (const k of keys) {
    const n = next(10);
    if (n < 4) said.kept.push(k);
    else if (n === 4) said.unanswered.push(k);
    else if (n === 5) said.dropped.push(k);
  }
  return { keys: new Set(keys), kept: new Set(said.kept), said };
}

const OPERATIONS = ['either', 'both', 'first_not_second'] as const;

function expected(op: (typeof OPERATIONS)[number], a: Truth, b: Truth): string[] {
  const all = new Set([...a.keys, ...b.keys]);
  return [...all]
    .filter((k) =>
      op === 'either' ? a.kept.has(k) || b.kept.has(k) : op === 'both' ? a.kept.has(k) && b.kept.has(k) : a.kept.has(k) && !b.kept.has(k),
    )
    .sort();
}

/** The three results, checked against the sets, the preview and each other. */
async function oracle(a: { id: string; truth: Truth }, b: { id: string; truth: Truth }) {
  const before = (await w.preview(a.id, b.id)).preview;
  const sizes: Record<string, number> = {};
  for (const op of OPERATIONS) {
    const want = expected(op, a.truth, b.truth);
    expect(before.sizes[op], `size of ${op} before`).toBe(want.length);
    if (want.length === 0) {
      expect((await w.start(a.id, b.id, op)).status).toBe(400);
    } else {
      const made = await w.combine(a.id, b.id, op);
      expect(await w.keptKeys(made.id), op).toEqual(want);
      const kept = await w.selectionPosts(made.id, 'kept');
      const numbers = new Map(w.postsIn(made.collectionId).map((p) => [key(p), p.id]));
      const origins = originsOfSelection(made.id, [...numbers.values()]);
      for (const post of kept) {
        const k = keyOfPost(post);
        expect(origins.get(numbers.get(k)!)!.names).toEqual(post.origins);
        const wanted = [...(a.truth.kept.has(k) ? ['A'] : []), ...(op !== 'first_not_second' && b.truth.kept.has(k) ? ['B'] : [])];
        expect(post.origins, `origins of ${k} in ${op}`).toEqual(wanted);
      }
    }
    sizes[op] = want.length;
  }
  expect(sizes.either).toBe(sizes.both! + sizes.first_not_second! + (await backwards(a, b)));
}

const backwards = async (a: { id: string; truth: Truth }, b: { id: string; truth: Truth }) =>
  (await w.preview(b.id, a.id)).preview.sizes.first_not_second as number;

/** A collection of the project with a selection of it. */
function one(project: string, next: (n: number) => number, side: number) {
  const spec = generate(next, side);
  const collection = w.collection(project, spec);
  const truth = judge(next, spec.posts.map(key));
  return { collection, truth, id: w.select(collection, `side ${side}`, truth.said) };
}

describe('the three results', () => {
  it('are those of plain sets for two selections of one collection, unanswered and dropped posts left out', async () => {
    for (let seed = 1; seed <= 6; seed++) {
      const next = random(seed);
      const project = w.project();
      const first = one(project, next, 1);
      const truth = judge(next, [...first.truth.keys]);
      const id = w.select(first.collection, 'other', truth.said);
      await oracle(first, { id, truth });
    }
  });

  it('are those of plain sets across collections, which are merged first', async () => {
    for (let seed = 11; seed <= 16; seed++) {
      const next = random(seed);
      const project = w.project();
      await oracle(one(project, next, 1), one(project, next, 2));
    }
  });

  it('are those of plain sets where one collection is a part of the other, without another merge', async () => {
    for (let seed = 21; seed <= 24; seed++) {
      const next = random(seed);
      const project = w.project();
      const a = one(project, next, 1);
      const b = one(project, next, 2);
      const merged = await w.merge(project, [[a.collection, 'x'], [b.collection, 'y']]);
      const keys = w.postsIn(merged).map(key);
      const truth = judge(next, keys);
      const big = { id: w.select(merged, 'big', truth.said), truth };
      const count = () => (w.db.getDb().prepare('SELECT count(*) AS n FROM collections WHERE project_id = ?').get(project) as { n: number }).n;
      const before = count();
      await oracle(a, big);
      await oracle(big, a);
      expect(count()).toBe(before);
    }
  });

  it('are those of plain sets when a combined selection is combined again', async () => {
    for (let seed = 31; seed <= 34; seed++) {
      const next = random(seed);
      const project = w.project();
      const [a, b, c] = [one(project, next, 1), one(project, next, 2), one(project, next, 3)];
      const want = expected('either', a.truth, b.truth);
      if (want.length === 0) continue;
      const ab = await w.combine(a.id, b.id, 'either');
      const keys = new Set([...a.truth.keys, ...b.truth.keys]);
      await oracle({ id: ab.id, truth: { keys, kept: new Set(want), said: {} } }, c);
    }
  });
});

describe('two selections of different collections', () => {
  const pair = () => {
    const project = w.project();
    const next = random(77);
    return { project, a: one(project, next, 1), b: one(project, next, 2) };
  };
  const merges = (project: string) =>
    (w.db.getDb().prepare("SELECT count(DISTINCT collection_id) AS n FROM collection_parts WHERE collection_id IN (SELECT id FROM collections WHERE project_id = ?)").get(project) as { n: number }).n;

  it('make one merged collection, however often they are combined', async () => {
    const { project, a, b } = pair();
    const first = await w.combine(a.id, b.id, 'either');
    const second = await w.combine(b.id, a.id, 'either');
    expect(second.collectionId).toBe(first.collectionId);
    expect(merges(project)).toBe(1);
  });

  it('make one merged collection also when two requests run side by side', async () => {
    const { project, a, b } = pair();
    const [x, y] = await Promise.all([w.combine(a.id, b.id, 'either'), w.combine(a.id, b.id, 'either')]);
    expect(x.collectionId).toBe(y.collectionId);
    expect(merges(project)).toBe(1);
  });

  it('wait for a merge of the same two that was started by hand, and use it', async () => {
    const { project, a, b } = pair();
    const byHand = w.merge(project, [[b.collection, 'south'], [a.collection, 'north']]);
    const made = await w.combine(a.id, b.id, 'either');
    expect(made.collectionId).toBe(await byHand);
    expect(merges(project)).toBe(1);
  });

  it('keep the merged collection when the run is cancelled after the merge, name it, and use it when tried again', async () => {
    const { cancelRun, subscribe } = await import('../src/server/runs.js');
    const { project, a, b } = pair();
    const { body } = await w.start(a.id, b.id, 'either');
    subscribe(body.runId, (e) => {
      if (e.data?.phase === 'combine') cancelRun(body.runId);
    });
    const run = await w.waitRun(body.runId);
    expect(run).toMatchObject({ status: 'cancelled', selectionId: null, collectionId: expect.any(String) });
    expect((await w.combine(a.id, b.id, 'either')).collectionId).toBe(run.collectionId);
    expect(merges(project)).toBe(1);
  });

  it('leave every row of the originals as it was, and the result usable when they are deleted', async () => {
    const { a, b } = pair();
    const rows = () => ({
      ...w.rowsOf([a.collection, b.collection]),
      posts2: w.db.getDb().prepare('SELECT * FROM selection_posts WHERE selection_id IN (?, ?) ORDER BY selection_id, post_id').all(a.id, b.id),
    });
    const before = rows();
    const made = await w.combine(a.id, b.id, 'either');
    expect(rows()).toEqual(before);
    const kept = await w.keptKeys(made.id);
    await w.remove('collections', a.collection);
    await w.remove('collections', b.collection);
    expect(await w.keptKeys(made.id)).toEqual(kept);
  });

  it('asked no model and no Telegram', () => {
    expect(requests).toEqual([]);
  });
});
