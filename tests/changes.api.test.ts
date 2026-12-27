// What changed between two collections of a line (#163), over the HTTP API with a fake Telegram that
// answers otherwise the second time. The rule: nothing is news that isn't.
import { beforeEach, describe, expect, it } from 'vitest';
import { app, asks, call, refresh } from './helpers/refreshApp.js';
import { ended, job, portProject, remove, rows, telegram, walk, type Channel, type Message } from './helpers/refreshWorld.js';
import { getDb } from '../src/server/sqlite.js';
import type { Changes } from '../src/shared/changes.js';
import { appOf } from './helpers/appOf.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerRuns } = await import('../src/server/api/runs.js');
  const { registerChanges } = await import('../src/server/changes/routes.js');
  const { registerMerge } = await import('../src/server/combine/routes.js');
  const { registerDeletion } = await import('../src/server/api/deletion.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerRuns, registerChanges, registerMerge, registerDeletion, registerRefresh);
});

const HOUR = 3600;
const now = () => Math.floor(Date.now() / 1000);
const WORDS = ['cranes', 'ferries', 'salmon', 'timber', 'lighthouse', 'customs', 'dredging', 'icebreaker', 'warehouse', 'pilot boats', 'shipyard', 'tide tables'];
const textOf = (channel: string, n: number) =>
  `Report ${n} from ${channel}: the ${WORDS[n % 12]} of the port were discussed by ${WORDS[(n * 5 + 3) % 12]} people who want ${WORDS[(n * 7 + 1) % 12]} number ${n * 137} moved.`;

/** A post: the higher the number, the newer, as on Telegram. */
const msg = (channel: string, id: number, hoursAgo = 100 - id): Message => ({ id, text: textOf(channel, id), date: now() - hoursAgo * HOUR });
const service = (id: number, hoursAgo = 100 - id): Message => ({ id, text: '', date: now() - hoursAgo * HOUR, service: true });
const channel = (tgId: string, username: string, ids: number[], similar: string[] = []): Channel => ({
  tgId,
  username,
  title: username[0]!.toUpperCase() + username.slice(1),
  similar,
  posts: ids.map((id) => msg(username, id)),
});

beforeEach(() => {
  telegram.channels = [channel('11', 'alpha', [1, 2, 3, 4, 5], ['beta']), channel('12', 'beta', [1, 2, 3])];
});

const of = (username: string) => telegram.channels.find((c) => c.username === username)!;
const without = (username: string, ...ids: number[]) => {
  of(username).posts = of(username).posts.filter((p) => !ids.includes(p.id));
};
const publish = (username: string, id: number, hoursAgo = 0) => of(username).posts.push(msg(username, id, hoursAgo));

async function changes(a: string, b: string): Promise<Changes> {
  const { status, body } = await call<{ changes: Changes }>('GET', `/api/changes/${a}/${b}`);
  expect(status, JSON.stringify(body)).toBe(200);
  return body.changes;
}

async function again(collectionId: string, choice: object = {}) {
  const view = await refresh(collectionId, choice);
  expect(view.state, JSON.stringify(view.steps)).toBe('done');
  // Of a merged collection, the walks of its parts come first and the merge last.
  return view.steps.filter((s) => s.result?.kind === 'collection').at(-1)!.result!.id;
}

const counts = (c: Changes) => ({ new: c.posts.new, edited: c.posts.edited, gone: c.posts.gone, same: c.posts.same });
const not = (c: Changes) => c.posts.notComparable.map((n) => `${n.side} ${n.reason} ${n.count}`).sort();

/** A walk's window, as a refresh takes it over. */
function window(collectionId: string, hours: number): void {
  const row = getDb().prepare('SELECT snapshot FROM collections WHERE id = ?').get(collectionId) as { snapshot: string };
  const snapshot = JSON.parse(row.snapshot);
  snapshot.window.hours = { origin: 'recorded', recorded: hours };
  getDb().prepare('UPDATE collections SET snapshot = ? WHERE id = ?').run(JSON.stringify(snapshot), collectionId);
}

describe('what changed between two collections', () => {
  it('says that nothing changed where Telegram answers the same, whichever is picked first', async () => {
    const first = await walk();
    const second = await again(first.collectionId);

    const got = await changes(second, first.collectionId);

    expect([got.earlier.id, got.later.id]).toEqual([first.collectionId, second]);
    expect(counts(got)).toEqual({ new: 0, edited: 0, gone: 0, same: 8 });
    expect(not(got)).toEqual([]);
    expect(got.headline).toBe('Nothing changed');
    expect(got.channels.map((c) => c.state)).toEqual(['both', 'both']);
  });

  it('names new, edited and no longer returned posts', async () => {
    const first = await walk();
    without('alpha', 3);
    publish('alpha', 9);
    of('alpha').posts.find((p) => p.id === 2)!.text = 'Report 2 was corrected.';

    const got = await changes(first.collectionId, await again(first.collectionId));

    expect(counts(got)).toEqual({ new: 1, edited: 1, gone: 1, same: 6 });
    expect(got.headline).toBe('1 new post, 1 edited, 1 no longer returned by Telegram');
  });

  it('calls nothing gone that fell under the limit, also when service messages cut the channel below it', async () => {
    of('alpha').posts = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => msg('alpha', n));
    const first = await walk(await portProject({ postsPerChannel: 10 }));
    // Two new messages of which one is no post: the limit of ten now reaches back to number 3 only.
    of('alpha').posts.push(msg('alpha', 11, 0), service(12, 0));

    const got = await changes(first.collectionId, await again(first.collectionId));

    expect(counts(got)).toEqual({ new: 1, edited: 0, gone: 0, same: 11 });
    expect(not(got)).toEqual(['earlier limit 2']);
  });

  it('calls nothing gone under a limit that was lowered, and nothing new under one that was raised', async () => {
    const first = await walk();
    telegram.cap = 2;
    const lower = await again(first.collectionId);

    const down = await changes(first.collectionId, lower);
    expect(counts(down)).toEqual({ new: 0, edited: 0, gone: 0, same: 4 });
    expect(not(down)).toEqual(['earlier limit 4']);
    expect(down.headline).toBe('Nothing changed in what could be compared');

    delete telegram.cap;
    const up = await changes(lower, await again(lower));
    expect(counts(up)).toEqual({ new: 0, edited: 0, gone: 0, same: 4 });
    expect(not(up)).toEqual(['later limit 4']);
  });

  it('keeps apart what lies outside a shorter and a longer window', async () => {
    of('alpha').posts.unshift(msg('alpha', 0, 2000));
    const first = await walk();
    window(first.collectionId, 97.5);
    const shorter = await again(first.collectionId);

    // Posts 1 and 2 of each channel are older than 98 hours; post 0 the first walk never read.
    const down = await changes(first.collectionId, shorter);
    expect(counts(down)).toEqual({ new: 0, edited: 0, gone: 0, same: 4 });
    expect(not(down)).toEqual(['earlier window 4']);

    window(shorter, 4000);
    const up = await changes(shorter, await again(shorter));
    expect(counts(up)).toEqual({ new: 0, edited: 0, gone: 0, same: 4 });
    expect(not(up)).toEqual(['later window 5']);
  });

  it('calls a post new that was published while the first walk was still going on', async () => {
    telegram.during = (username) => {
      if (username === 'beta' && !of('alpha').posts.some((p) => p.id === 6)) publish('alpha', 6, 0);
    };
    const first = await walk();
    delete telegram.during;

    const got = await changes(first.collectionId, await again(first.collectionId));

    expect(counts(got)).toEqual({ new: 1, edited: 0, gone: 0, same: 8 });
  });

  it('sees no change in a post edited back, and says of one that comes back that it wasn’t returned', async () => {
    const first = await walk();
    const original = of('alpha').posts[1]!.text;
    const back = of('alpha').posts[2]!;
    of('alpha').posts[1]!.text = 'Edited for a day.';
    without('alpha', 3);
    const second = await again(first.collectionId);
    of('alpha').posts[1]!.text = original;
    of('alpha').posts.splice(2, 0, back);
    const third = await again(second);

    const whole = await changes(first.collectionId, third);
    expect(counts(whole)).toEqual({ new: 0, edited: 0, gone: 0, same: 8 });
    expect(whole.headline).toBe('Nothing changed');
    const last = await changes(second, third);
    expect(counts(last)).toEqual({ new: 0, edited: 1, gone: 0, same: 6 });
    expect(not(last)).toEqual(['later not_returned 1']);
  });

  it('compares any two of a line, also with the one between them deleted, and no other two', async () => {
    const first = await walk();
    const second = await again(first.collectionId);
    publish('beta', 4);
    const third = await again(second);
    await remove('collections', second);

    expect(counts(await changes(third, first.collectionId))).toEqual({ new: 1, edited: 0, gone: 0, same: 8 });
    const other = await walk(first.projectId);
    const no = await call('GET', `/api/changes/${first.collectionId}/${other.collectionId}`);
    expect(no.status).toBe(400);
    expect(no.body.error).toContain('Combine them');
    const line = await call<{ collections: { id: string }[] }>('GET', `/api/collections/${first.collectionId}/changes`);
    expect(line.body.collections.map((c) => c.id)).toEqual([third]);
  });

  it('says why a channel is gone when it can’t be read, and calls none of its posts missing', async () => {
    const first = await walk();
    telegram.closed = ['beta'];

    const got = await changes(first.collectionId, await again(first.collectionId));

    expect(counts(got)).toEqual({ new: 0, edited: 0, gone: 0, same: 5 });
    expect(not(got)).toEqual(['earlier channel_once 3']);
    expect(got.channels.find((c) => c.title === 'Beta')).toMatchObject({ state: 'gone', why: 'unreadable' });
    expect(got.channels.find((c) => c.title === 'Beta')!.detail).toContain('CHANNEL_PRIVATE');
    expect(got.headline).toBe('Nothing changed in what could be compared');
  });

  it('names a channel under another username and title as the same one', async () => {
    const first = await walk();
    Object.assign(of('beta'), { username: 'beta_port', title: 'Beta Port' });
    of('alpha').similar = ['beta_port'];

    const got = await changes(first.collectionId, await again(first.collectionId));

    expect(counts(got)).toEqual({ new: 0, edited: 0, gone: 0, same: 8 });
    expect(got.channels.find((c) => c.tgId === '12')).toMatchObject({ state: 'both', renamed: { title: ['Beta', 'Beta Port'], username: ['beta', 'beta_port'] } });
  });

  it('says of a seed that its public name leads nowhere now, not that nobody recommended it', async () => {
    const projectId = await portProject();
    const seed = (tgId: string, username: string) => ({ tgId, username, title: username, participants: 5000 });
    await app.inject({ method: 'PATCH', url: `/api/projects/${projectId}`, payload: { seeds: [seed('11', 'alpha'), seed('12', 'beta')] } });
    const first = await walk(projectId);
    of('alpha').similar = [];
    of('beta').username = 'beta_moved';

    const got = await changes(first.collectionId, await again(first.collectionId));

    expect(got.channels.find((c) => c.tgId === '12')).toMatchObject({ state: 'gone', why: 'seed_not_found' });
    expect(not(got)).toEqual(['earlier channel_once 3']);
  });

  it('neither offers nor compares a collection that is still being made', async () => {
    const first = await walk();
    const second = await again(first.collectionId);
    getDb().prepare("UPDATE collections SET status = 'being_made' WHERE id = ?").run(second);

    const no = await call('GET', `/api/changes/${first.collectionId}/${second}`);
    expect(no.status).toBe(400);
    expect(no.body.error).toContain('still being made');
    const line = await call<{ collections: unknown[] }>('GET', `/api/collections/${first.collectionId}/changes`);
    expect(line.body.collections).toEqual([]);
    getDb().prepare("UPDATE collections SET status = 'finished' WHERE id = ?").run(second);
  });

  it('names a new recommendation as new and one that is gone as not recommended', async () => {
    const first = await walk();
    telegram.channels.push(channel('13', 'gamma', [1, 2]));
    of('alpha').similar = ['gamma'];

    const got = await changes(first.collectionId, await again(first.collectionId));

    expect(got.channels.find((c) => c.tgId === '13')).toMatchObject({ state: 'new', why: 'came' });
    expect(got.channels.find((c) => c.tgId === '12')).toMatchObject({ state: 'gone', why: 'not_recommended' });
    expect(not(got)).toEqual(['earlier channel_once 3', 'later channel_once 2']);
  });

  it('says that a channel is over the limit of channels', async () => {
    const first = await walk(await portProject({ maxChannelsTotal: 2 }));
    telegram.channels.push(channel('13', 'gamma', [1, 2]));
    of('alpha').similar = ['gamma', 'beta'];

    const got = await changes(first.collectionId, await again(first.collectionId));

    expect(got.channels.find((c) => c.tgId === '12')).toMatchObject({ state: 'gone', why: 'over_limit' });
  });

  it('can’t find a channel new when only the same channels are read', async () => {
    const first = await walk();
    telegram.channels.push(channel('13', 'gamma', [1, 2]));
    of('alpha').similar = ['gamma'];

    const got = await changes(first.collectionId, await again(first.collectionId, { channels: 'same' }));

    expect(got.channels.map((c) => c.state)).toEqual(['both', 'both']);
    expect(got.headline).toBe('Nothing changed');
  });

  it('calls no post missing of a channel that an incomplete collection didn’t get to', async () => {
    const cancel = async (username: string) => {
      if (username !== 'alpha') return;
      const run = rows<{ id: string }>("SELECT id FROM runs WHERE status = 'running' AND kind = 'walk'")[0]!;
      await call('POST', `/api/runs/${run.id}/cancel`);
    };
    const projectId = await portProject();
    const seed = (tgId: string, username: string) => ({ tgId, username, title: username, participants: 5000 });
    await app.inject({ method: 'PATCH', url: `/api/projects/${projectId}`, payload: { seeds: [seed('11', 'alpha'), seed('12', 'beta')] } });
    telegram.during = cancel;
    const started = await call<{ runId: string }>('POST', `/api/projects/${projectId}/runs`, { thenRun: 'nothing' });
    const half = (await ended(started.body.runId)).collectionId!;
    delete telegram.during;
    const whole = await again(half);

    const forward = await changes(half, whole);
    expect(forward.earlier.incomplete).toBe(true);
    expect(counts(forward)).toEqual({ new: 0, edited: 0, gone: 0, same: 5 });
    expect(not(forward)).toEqual(['later channel_once 3']);
    expect(forward.channels.find((c) => c.tgId === '12')).toMatchObject({ state: 'new', why: 'read_now' });

    telegram.during = cancel;
    const view = await refresh(whole);
    delete telegram.during;
    const cut = rows<{ id: string }>('SELECT collection_id AS id FROM refresh_lines WHERE of_id = ?', whole)[0]!.id;
    expect(view.state).not.toBe('done');
    const back = await changes(whole, cut);
    expect(back.later.incomplete).toBe(true);
    expect(counts(back)).toEqual({ new: 0, edited: 0, gone: 0, same: 5 });
    expect(not(back)).toEqual(['earlier channel_once 3']);
    expect(back.channels.find((c) => c.tgId === '12')).toMatchObject({ state: 'gone', why: 'not_reached' });
  });

  it('counts only from the oldest post on where nobody recorded how far a walk read', async () => {
    const first = await walk();
    getDb().prepare('DELETE FROM channel_readings WHERE collection_id = ?').run(first.collectionId);
    of('alpha').posts.unshift(msg('alpha', 0, 101));
    const second = await again(first.collectionId);
    getDb().prepare('DELETE FROM channel_readings WHERE collection_id = ?').run(second);

    const got = await changes(first.collectionId, second);
    expect(not(got)).toEqual(['later older 1']);
    expect(counts(got)).toEqual({ new: 0, edited: 0, gone: 0, same: 8 });

    // The first post of a channel is missing: a walk that didn't say how far it read can't know.
    without('alpha', 0, 1);
    const third = await again(second);
    getDb().prepare('DELETE FROM channel_readings WHERE collection_id = ?').run(third);
    expect(not(await changes(second, third))).toEqual(['earlier older 2']);
  });

  it('compares a merged collection with its refresh, each walk by itself', async () => {
    const one = await walk(await portProject());
    telegram.channels = [channel('11', 'alpha', [4, 5], []), channel('12', 'beta', [1, 2, 3])];
    const two = await walk(one.projectId);
    const merge = await job(`/api/projects/${one.projectId}/merge`, { collections: [{ id: one.collectionId, name: 'first' }, { id: two.collectionId, name: 'second' }] });
    const merged = merge.run.collectionId!;
    telegram.channels = [channel('11', 'alpha', [1, 2, 3, 4, 5], ['beta']), channel('12', 'beta', [1, 2, 3])];
    telegram.closed = ['beta'];
    const refreshed = await again(merged);

    const got = await changes(merged, refreshed);

    expect(counts(got)).toEqual({ new: 0, edited: 0, gone: 0, same: 5 });
    expect(not(got)).toEqual(['earlier channel_once 3']);
    // The group of a merged collection says each post's origin, as its own list does (#162).
    const list = await call<{ page: { posts: { origins?: string[] }[]; origins?: unknown[] } }>('GET', `/api/changes/${merged}/${refreshed}/posts?group=nc-earlier`);
    expect(list.body.page.posts.map((p) => p.origins)).toEqual([['first'], ['first'], ['first']]);
  });
});
