import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { warningsFor } from '../src/shared/warnings.js';
import { at, mergeWorld, type MergeWorld, type Spec } from './helpers/mergeWorld.js';
import { appOf } from './helpers/appOf.js';

/** Merging through the API: what is refused, what the overlap says, and what a merged collection holds (#159). */

let w: MergeWorld;
beforeAll(async () => {
  w = await mergeWorld(async () => {
    const { registerRuns } = await import('../src/server/api/runs.js');
    const { registerCollections } = await import('../src/server/api/collections.js');
    const { registerMerge } = await import('../src/server/combine/routes.js');
    const { registerDeletion } = await import('../src/server/api/deletion.js');
    return appOf(registerRuns, registerCollections, registerMerge, registerDeletion);
  });
});
afterAll(() => w.close());

const posts = (channel: string, ...ids: number[]) => ids.map((msgId) => ({ channel, msgId, text: `Post ${channel}/${msgId} about the harbour.` }));

function two() {
  const project = w.project();
  const a = w.collection(project, { posts: [...posts('1', 1, 2), ...posts('2', 1)], readAt: at(0), name: 'East' });
  const b = w.collection(project, { posts: [...posts('1', 2, 3), ...posts('3', 1)], readAt: at(1) });
  return { project, a, b };
}

const preview = (project: string, collections: string[]) => w.call('POST', `/api/projects/${project}/merge/preview`, { collections });
const start = (project: string, collections: { id: string; name: string }[]) => w.call('POST', `/api/projects/${project}/merge`, { collections });

describe('what can be merged', () => {
  it('refuses fewer than two, the same twice, another project’s and one still being made, with the reason', async () => {
    const { project, a, b } = two();
    const other = two();
    const running = w.db.collectionOfRun(w.db.createRun(project, w.db.emptyStats()));
    for (const [ids, reason] of [
      [[a], /two or more/],
      [[a, a], /chosen twice/],
      [[a, other.a], /another project/],
      [[a, running], /still being made/],
    ] as const) {
      const res = await preview(project, [...ids]);
      expect(res.status, String(reason)).toBe(400);
      expect(res.body.error).toMatch(reason);
      expect((await start(project, ids.map((id, i) => ({ id, name: `n${i}` })))).body.error).toMatch(reason);
    }
    expect((await preview('none', [a, b])).status).toBe(404);
    expect((await preview(project, [a, 'none'])).status).toBe(404);
  });

  it.each([
    [['', 'b'], /Give each part a short name/],
    [['  ', 'b'], /Give each part a short name/],
    [['x'.repeat(41), 'b'], /at most 40/],
    [['North', ' north '], /different short name/],
    [['North', 'No\u200brth\u200f'], /different short name/],
    [['Caf\u00e9', 'Cafe\u0301'], /different short name/],
    [['\u200d', 'b'], /Give each part a short name/],
    [['👩‍👩‍👧‍👦'.repeat(41), 'b'], /at most 40/],
  ])('refuses the short names %j', async (names, reason) => {
    const { project, a, b } = two();
    const res = await start(project, [{ id: a, name: names[0]! }, { id: b, name: names[1]! }]);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(reason);
  });
});

describe('a short name', () => {
  it('counts characters as they are seen, and is kept in one line without marks of writing direction', async () => {
    const { project, a, b } = two();
    const families = '👩‍👩‍👧‍👦'.repeat(40);
    const merged = await w.merge(project, [[a, families], [b, ' شمال\n\u202eغرب\u2069 ']]);
    expect((await w.detail(merged)).mergedOf).toEqual([families, 'شمال غرب']);
  });
});

describe('the overlap seen before merging', () => {
  it('counts each part’s posts and channels, those in several and in all, and the time each covers', async () => {
    const { project, a, b } = two();
    const { preview: p } = (await preview(project, [a, b])).body;
    expect(p.posts).toEqual({ total: 5, inSeveral: 1, inAll: 1 });
    expect(p.channels).toEqual({ total: 3, inSeveral: 1, inAll: 1 });
    expect(p.parts.map((x: any) => [x.posts, x.channels, x.shortName])).toEqual([[3, 2, 'East'], [3, 2, 'Collection 2']]);
    expect(p.parts[0].to).toBe(Date.parse(at(0)) / 1000);
    expect(p.parts[0].from).toBe(Date.parse(at(-1)) / 1000);
    expect(p.sameParts).toEqual([]);
  });

  it('starts the short names different from each other', async () => {
    const project = w.project();
    const ids = ['n'.repeat(60), 'N'.repeat(60), 'n\u200b'.repeat(60), '🇩🇪'.repeat(60)].map((name) => w.collection(project, { posts: posts('1', 1), name }));
    const names = (await preview(project, ids)).body.preview.parts.map((p: any) => p.shortName);
    expect(names).toEqual([`${'n'.repeat(39)}…`, `${'N'.repeat(37)}… 2`, `${'n'.repeat(37)}… 3`, `${'🇩🇪'.repeat(39)}…`]);
    expect((await start(project, ids.map((id, i) => ({ id, name: names[i] })))).status).toBe(202);
  });

  it.each([
    [0, 24, false],
    [0.1, 24, false],
    [0.3, 24, true],
    [3, 24, true],
  ])('warns when the time all cover is under 80 %% of the time any covers: %d days apart', async (days, hours, uneven) => {
    const project = w.project();
    const a = w.collection(project, { posts: posts('1', 1), readAt: at(0), hours });
    const b = w.collection(project, { posts: posts('1', 2), readAt: at(days), hours });
    const { preview: p } = (await preview(project, [a, b])).body;
    expect(p.uneven).toBe(uneven);
  });

  it('sees the time between the parts of a part that was itself merged', async () => {
    const project = w.project();
    const day = (days: number, hours = 24) => w.collection(project, { posts: posts('1', 1), readAt: at(days), hours });
    const apart = await w.merge(project, [[day(0), 'first'], [day(9), 'last']]);
    const all = day(9, 240);
    const { preview: p } = (await preview(project, [apart, all])).body;
    expect([p.sharedTime, p.uneven]).toEqual([0.2, true]);
    const merged = (await w.detail(await w.merge(project, [[apart, 'ends'], [all, 'all']]))).merged;
    expect([merged.sharedTime, merged.uneven]).toEqual([0.2, true]);
  });

  it('gives no warning where a window is unknown', async () => {
    const { project, a, b } = two();
    w.db.getDb().prepare('UPDATE collections SET snapshot = NULL WHERE id = ?').run(a);
    const { preview: p } = (await preview(project, [a, b])).body;
    expect([p.sharedTime, p.uneven, p.parts[0].from]).toEqual([null, false, null]);
  });

  it('says that a merge of the same parts exists, and allows another', async () => {
    const { project, a, b } = two();
    const first = await w.merge(project, [[a, 'e'], [b, 'w']]);
    expect((await preview(project, [b, a])).body.preview.sameParts).toEqual([{ id: first, names: ['e', 'w'] }]);
    await w.merge(project, [[a, 'x'], [b, 'y']]);
    expect((await preview(project, [a, b])).body.preview.sameParts).toHaveLength(2);
  });
});

describe('the channels of a merged collection', () => {
  const states = ['expanded', 'gated_out', 'fetched', 'failed', 'skipped', 'joined', 'queued'] as const;
  const read = new Set(['expanded', 'gated_out', 'fetched']);

  it.each(states.flatMap((x) => states.map((y) => [x, y] as const)))('is read when any part read it: %s and %s', async (x, y) => {
    const project = w.project();
    const one = (status: typeof x, readAt: string): Spec => ({
      posts: posts('9', 1),
      channels: [{ id: '5', status, depth: status === x ? 2 : 1, ...(read.has(status) ? {} : { reason: `was ${status}` }) }],
      readAt,
    });
    const merged = await w.merge(project, [[w.collection(project, one(x, at(0))), 'x'], [w.collection(project, one(y, at(1))), 'y']]);
    const channel = (await w.channelsOf(merged)).find((c) => c.tgId === '5');
    expect(read.has(channel.status)).toBe(read.has(x) || read.has(y));
    // Nobody loses a channel that no part read, with its reason.
    if (!read.has(x) && !read.has(y)) expect(channel.reason).toBe(`was ${channel.status}`);
    expect(channel.depth).toBe(x === y ? 2 : 1);
  });

  it('gives a username that has moved on to the channel that had it last, so that no post links to another channel', async () => {
    const project = w.project();
    const read = (channels: Record<string, string>, readAt: string) => {
      const id = w.collection(project, { posts: Object.keys(channels).flatMap((c) => posts(c, 1)), readAt });
      for (const [c, username] of Object.entries(channels)) {
        w.db.getDb().prepare('UPDATE collection_channels SET username = ? WHERE collection_id = ? AND tg_id = ?').run(username, id, c);
      }
      return id;
    };
    const early = read({ '-1001': 'harbour_news', '-1002': 'tides' }, at(0));
    const late = read({ '-1003': 'Harbour_News' }, at(1));
    const merged = await w.merge(project, [[late, 'late'], [early, 'early']]);
    const links = Object.fromEntries((await w.postsOf(merged)).map((p) => [p.channelTgId, p.url]));
    expect(links).toEqual({ '-1001': 'https://t.me/c/1/1', '-1002': 'https://t.me/tides/1', '-1003': 'https://t.me/Harbour_News/1' });
  });

  it('takes title and about of the later reading that has them', async () => {
    const project = w.project();
    const a = w.collection(project, { posts: posts('1', 1), channels: [{ id: '1', title: 'Old name' }], readAt: at(0) });
    const b = w.collection(project, { posts: posts('1', 2), channels: [{ id: '1', title: 'New name' }], readAt: at(1) });
    const merged = await w.merge(project, [[b, 'b'], [a, 'a']]);
    expect((await w.channelsOf(merged))[0].title).toBe('New name');
  });
});

describe('a merged collection', () => {
  it('is incomplete when a part is', async () => {
    const { project, a, b } = two();
    w.db.getDb().prepare("UPDATE collections SET status = 'incomplete' WHERE id = ?").run(b);
    const merged = await w.merge(project, [[a, 'a'], [b, 'b']]);
    const c = await w.detail(merged);
    expect(c.status).toBe('incomplete');
    expect(c.merged.parts.map((p: any) => p.status)).toEqual(['finished', 'incomplete']);

    const { preview } = (await w.call('POST', `/api/collections/${merged}/preview`, {})).body;
    expect(preview.incompleteParts).toEqual(['b']);
    const warning = warningsFor({ ...preview, collectionIncomplete: true, brokeOff: false, kept: 1, read: 2, droppedByPrefilter: 0, withoutAnswer: 0 }).find((x) => x.kind === 'incomplete_collection')!;
    expect(warning.unusual).toMatch(/^The merging is finished, but the part “b” was incomplete when merged/);
    expect(warning.tryThis).toMatch(/then merge/);
  });

  it('says what it was made from, and the original what was made from it, also in its deletion list', async () => {
    const { project, a, b } = two();
    const merged = await w.merge(project, [[a, 'east'], [b, 'west']]);
    const c = await w.detail(merged);
    expect(c.mergedOf).toEqual(['east', 'west']);
    expect(c.runId).not.toBeNull();
    expect(c.selections).toEqual([]);
    expect(c.merged.parts.map((p: any) => [p.shortName, p.name, p.posts, p.channels, p.exists])).toEqual([
      ['east', 'East', 3, 2, true],
      ['west', '', 3, 2, true],
    ]);
    expect([c.merged.postsInSeveral, c.merged.editedPosts]).toEqual([1, 0]);
    expect((await w.detail(a)).mergedInto).toEqual([{ id: merged, names: ['east', 'west'] }]);
    expect((await w.call('GET', `/api/collections/${a}/deletion`)).body.list.mergedInto).toEqual([{ id: merged, names: ['east', 'west'] }]);
    const run = (await w.call('GET', `/api/runs/${c.runId}`)).body.run;
    expect([run.kind, run.status, run.collectionId, run.selectionId, run.deleted, run.stats.cost.totalUsd]).toEqual(['merge', 'done', merged, null, [], 0]);
    expect(run.stats.merge).toMatchObject({ posts: 5, channels: 3 });
    await w.remove('collections', a);
    expect((await w.detail(merged)).merged.parts.map((p: any) => p.exists)).toEqual([false, true]);
    expect((await w.postsOf(merged))).toHaveLength(5);
    await w.remove('collections', merged);
    expect((await w.call('GET', `/api/runs/${c.runId}`)).body.run.deleted).toEqual(['collection']);
  });

  it('has no comment set, commenter or key of an original, and says how many sets the parts have', async () => {
    const { project, a, b } = two();
    const d = w.db.getDb();
    const selection = d.prepare('SELECT id FROM selections WHERE collection_id = ?').get(a)!.id as string;
    d.prepare('INSERT INTO collection_keys (collection_id, key) VALUES (?, ?)').run(a, Buffer.from('k'.repeat(32)));
    d.prepare('INSERT INTO commenters (collection_id, hash, number) VALUES (?, ?, 1)').run(a, Buffer.from('h'.repeat(32)));
    d.prepare("INSERT INTO comment_sets (id, selection_id, status, settings, created_at) VALUES ('set_1', ?, 'finished', '{}', '')").run(selection);
    const { preview: p } = (await preview(project, [a, b])).body;
    expect(p.commentSets).toBe(1);
    const merged = await w.merge(project, [[a, 'a'], [b, 'b']]);
    expect((await w.detail(merged)).merged.commentSets).toBe(1);
    // A next to the merge that holds A: its set is one set.
    expect((await preview(project, [a, merged])).body.preview.commentSets).toBe(1);
    expect((await w.detail(await w.merge(project, [[a, 'a'], [merged, 'both']]))).merged.commentSets).toBe(1);
    for (const table of ['collection_keys', 'commenters']) {
      expect(d.prepare(`SELECT count(*) AS n FROM ${table} WHERE collection_id = ?`).get(merged), table).toEqual({ n: 0 });
    }
    expect(d.prepare('SELECT count(*) AS n FROM comment_sets c JOIN selections s ON s.id = c.selection_id WHERE s.collection_id = ?').get(merged)).toEqual({ n: 0 });
  });

  it('leaves no half collection when the writing fails, and its sources aren’t deleted meanwhile', async () => {
    const { project, a, b } = two();
    const d = w.db.getDb();
    const before = d.prepare('SELECT count(*) AS n FROM collections').get();
    d.exec("CREATE TEMP TRIGGER fail_merge BEFORE INSERT ON merged_posts BEGIN SELECT RAISE(ABORT, 'disk on fire'); END");
    const res = await start(project, [{ id: a, name: 'a' }, { id: b, name: 'b' }]);
    const del = (await w.call('GET', `/api/collections/${a}/deletion`)).body;
    expect(del.inUse).toMatchObject({ kind: 'merge', runId: res.body.runId });
    expect((await w.call('DELETE', `/api/collections/${a}`, { token: del.token })).status).toBe(409);
    const run = await w.waitRun(res.body.runId);
    d.exec('DROP TRIGGER temp.fail_merge');
    expect([run.status, run.collectionId]).toEqual(['failed', null]);
    expect(run.error).toMatch(/disk on fire/);
    expect(d.prepare('SELECT count(*) AS n FROM collections').get()).toEqual(before);
    expect(d.prepare('SELECT count(*) AS n FROM collection_parts WHERE collection_id NOT IN (SELECT id FROM collections)').get()).toEqual({ n: 0 });
  });

  it('can be cancelled, and then nothing is made', async () => {
    const { project, a, b } = two();
    const res = await start(project, [{ id: a, name: 'a' }, { id: b, name: 'b' }]);
    expect((await w.call('POST', `/api/runs/${res.body.runId}/cancel`)).status).toBeLessThan(300);
    const run = await w.waitRun(res.body.runId);
    expect([run.status, run.collectionId]).toEqual(['cancelled', null]);
  });
});
