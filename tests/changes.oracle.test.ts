// A Telegram with a history (#163): posts are published, edited, hidden and removed at known times, also
// while a walk goes on. Walks with other windows, limits, depths and ways read it at two or three
// moments; some break off, some are merged, some recorded no limits. Each thing the app then says of a
// post is held against what really happened: nothing may be news that isn't, and what the app could
// know it must say.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asks, broken, call, db, refresh, tg } from './helpers/refreshApp.js';
import { noWaiting } from './helpers/noWaiting.js';
import { rows } from './helpers/refreshWorld.js';
import { lineBefore, setRefreshOf } from '../src/server/db/refreshLine.js';
import { getDb } from '../src/server/sqlite.js';
import type { Changes } from '../src/shared/changes.js';
import { appOf } from './helpers/appOf.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerRuns } = await import('../src/server/api/runs.js');
  const { registerChanges } = await import('../src/server/changes/routes.js');
  const { registerMerge } = await import('../src/server/combine/routes.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerRuns, registerChanges, registerMerge, registerRefresh);
});

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const START = Date.parse('2026-03-01T08:00:00Z');

/** Random numbers that can be repeated, also good in their low digits (mulberry32). */
function random(seed: number) {
  let s = seed;
  return (below: number) => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}

/** Times are in milliseconds; what never happens is at Infinity. */
interface Msg {
  id: number;
  at: number;
  versions: { from: number; text: string }[];
  service: boolean;
  /** Not returned from `removed` until `back`. */
  removed: number;
  back: number;
}
interface Chan {
  id: string;
  name: string;
  msgs: Msg[];
  privateFrom: number;
  renamed: number;
  similar: { from: number; names: string[] }[];
}
/** What a walk really read of a channel: the truth beside what the app recorded. */
interface Read {
  channel: string;
  at: number;
  since: number;
  /** The numbers of the posts it got. */
  seen: Set<number>;
  whole: boolean;
  ok: boolean;
}

let chans: Chan[] = [];
let log: Read[] = [];
/** The requests to Telegram of the walk that is going on, and at which of them it fails or is cancelled. */
let calls = 0;
let failAt = -1;
let cancelAt = -1;
let run = '';
let next = random(1);

const visible = (m: Msg, t: number) => m.at <= t && !(m.removed <= t && t < m.back);
const textAt = (m: Msg, t: number) => [...m.versions].reverse().find((v) => v.from <= t)!.text;
const nameAt = (c: Chan, t: number) => (t >= c.renamed ? `${c.name}_new` : c.name);
const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);
const tgOf = (c: Chan) => ({ tgId: c.id, username: nameAt(c, Date.now()), title: c.name, participants: 5000, verified: false, about: c.name, entity: { id: c.id } });

async function step() {
  calls++;
  pass(next(20) * MINUTE + 1000);
  if (calls === cancelAt && run) await call('POST', `/api/runs/${run}/cancel`);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  noWaiting();
  vi.mocked(tg.resolveChannel).mockImplementation(async (name: string) => {
    await step();
    const c = chans.find((x) => nameAt(x, Date.now()) === name.replace(/^@/, ''));
    if (!c || c.privateFrom <= Date.now()) throw new Error('USERNAME_NOT_OCCUPIED');
    return tgOf(c) as never;
  });
  vi.mocked(tg.similarChannels).mockImplementation(async (c, limit) => {
    await step();
    const list = [...chans.find((x) => x.id === c.tgId)!.similar].reverse().find((s) => s.from <= Date.now())!.names;
    return list.slice(0, limit).map((n) => tgOf(chans.find((x) => x.name === n)!)) as never;
  });
  vi.mocked(tg.fetchPosts).mockImplementation(async (c, { limit, sinceUnix }) => {
    calls++;
    pass(next(20) * 1000);
    const t = Date.now();
    const chan = chans.find((x) => x.id === c.tgId)!;
    const read: Read = { channel: chan.id, at: t, since: sinceUnix * 1000, seen: new Set(), whole: false, ok: false };
    log.push(read);
    if (chan.privateFrom <= t || calls === failAt) throw new Error('CHANNEL_PRIVATE');
    const most = Math.min(Math.max(limit, 1), 400);
    const posts: object[] = [];
    let messages = 0;
    let done = false;
    for (const m of chan.msgs.filter((x) => visible(x, t)).sort((a, b) => b.id - a.id).slice(0, most)) {
      messages++;
      if (m.service) continue;
      const date = Math.floor(m.at / 1000);
      if (date < sinceUnix) {
        done = true;
        break;
      }
      read.seen.add(m.id);
      posts.push({ channelTgId: c.tgId, msgId: m.id, date, text: textAt(m, t), views: 100 + next(50), forwards: 0, comments: 1, isForward: false, hasMedia: !textAt(m, t), links: [] });
    }
    read.ok = true;
    read.whole = done || messages < most;
    if (calls === cancelAt && run) await call('POST', `/api/runs/${run}/cancel`);
    pass(next(20) * MINUTE); // posts are published while the walk goes on
    return Object.assign(posts, { reach: read.whole ? 'whole' : 'cut' }) as never;
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  broken.during = null;
});

const WORDS = ['cranes', 'ferries', 'salmon', 'timber', 'lighthouse', 'customs', 'dredging', 'icebreaker', 'warehouse', 'pilot boats', 'shipyard', 'tide tables'];
const text = (c: string, n: number) =>
  `Report ${n} from ${c}: the ${WORDS[n % 12]} of the port were discussed by ${WORDS[(n * 5 + 3) % 12]} people who want ${WORDS[(n * 7 + 1) % 12]} number ${n * 137} moved.`;

function makeWorld(big: boolean) {
  const names = ['one', 'two', 'three', 'four', 'five'];
  chans = names.map((name, i): Chan => {
    const kind = next(8);
    const total = big && i < 2 ? 430 + next(60) : kind === 0 ? 0 : 4 + next(50);
    let t = START - 20 * DAY - next(10) * DAY;
    const span = (45 * DAY) / Math.max(total, 1);
    const msgs = Array.from({ length: total }, (_, n): Msg => {
      t += next(Math.ceil(span / MINUTE) * 2) * MINUTE + 1000;
      const versions = [{ from: 0, text: next(15) === 0 ? '' : text(name, n + 1) }];
      const edits = next(4) === 0 ? 1 + next(2) : 0;
      let e = t;
      for (let k = 0; k < edits; k++) {
        e += 1000 + next(20 * 24 * 60) * MINUTE;
        versions.push({ from: e, text: k === 1 ? versions[0]!.text : `${text(name, n + 1)} Corrected ${k}.` });
      }
      const removed = next(5) === 0 ? t + 1000 + next(20 * 24 * 60) * MINUTE : Infinity;
      const back = removed < Infinity && next(6) === 0 ? removed + next(20 * 24 * 60) * MINUTE : Infinity;
      return { id: n + 1, at: t, versions, service: kind === 1 || next(7) === 0, removed, back };
    });
    const some = () => names.filter((n) => n !== name && next(2) === 0);
    return {
      id: String(11 + i),
      name,
      msgs,
      privateFrom: i > 0 && next(8) === 0 ? START + next(12) * DAY : Infinity,
      renamed: next(8) === 0 ? START + next(12) * DAY : Infinity,
      similar: [{ from: 0, names: some() }, { from: START + next(12) * DAY, names: some() }],
    };
  });
}

async function over(id: string) {
  for (let i = 0; i < 3000; i++) {
    const r = db.getRun(id)!;
    if (r.status !== 'running') return r;
    await new Promise((go) => setTimeout(go, 3));
  }
  throw new Error('still running');
}

const settings = (big: boolean) => ({
  depth: next(3),
  lookbackHours: [72, 240, 480, 720, 720][next(5)],
  postsPerChannel: big ? [100, 300, 400][next(3)] : [10, 12, 20, 50][next(4)],
  maxChannelsTotal: 2 + next(6),
  maxSimilarPerChannel: 1 + next(4),
  language: 'en',
});

type Walked = { id: string; reads: Read[]; seeds?: string[] };

let seeds: string[] = [];

async function newWalk(projectId: string, trouble: number): Promise<Walked> {
  const from = log.length;
  calls = 0;
  run = '';
  failAt = trouble === 1 ? 2 + next(5) : -1;
  cancelAt = trouble === 2 ? 2 + next(6) : -1;
  if (trouble === 3) {
    broken.during = async (what) => {
      if (what === 'jev' && run) await call('POST', `/api/runs/${run}/cancel`);
    };
  }
  const res = await call<{ runId: string }>('POST', `/api/projects/${projectId}/runs`, { thenRun: 'nothing' });
  if (res.status !== 202) throw new Error(JSON.stringify(res.body));
  run = res.body.runId;
  const ended = await over(run);
  broken.during = null;
  failAt = cancelAt = -1;
  run = '';
  return { id: ended.collectionId!, reads: log.slice(from).filter((r) => r.ok), seeds };
}

async function listOf(url: string, group: string) {
  const got: string[] = [];
  let after: string | null = '';
  while (after !== null) {
    const { status, body }: any = await call('GET', `${url}/posts?group=${group}&limit=200${after ? `&after=${encodeURIComponent(after)}` : ''}`);
    if (status !== 200) throw new Error(JSON.stringify(body));
    got.push(...body.page.posts.map((p: any) => `${p.channelTgId}:${p.msgId}`));
    after = body.page.next ?? null;
  }
  return got;
}

const iso = (t: number) => new Date(t).toISOString();
/** The reading got as far back as the post, which Telegram didn't return then. */
const missedThere = (r: Read, m: Msg) => !visible(m, r.at) && m.at >= r.since && (r.whole || m.id >= Math.min(...r.seen));

async function judge(a: Walked, b: Walked, recorded: boolean): Promise<string[]> {
  const url = `/api/changes/${a.id}/${b.id}`;
  const res = await call<{ changes: Changes }>('GET', url);
  if (res.status !== 200) throw new Error(JSON.stringify(res.body));
  const c = res.body.changes;
  const wrong: string[] = [];
  const stored = (id: string) =>
    new Map(rows<{ k: string; text: string }>("SELECT channel_tg_id || ':' || msg_id AS k, text FROM collection_posts WHERE collection_id = ?", id).map((r) => [r.k, r.text]));
  const [sa, sb] = [stored(a.id), stored(b.id)];
  const of = (w: Walked, ch: string) => w.reads.filter((r) => r.channel === ch);

  const groups = new Map<string, string[]>();
  for (const g of ['new', 'edited', 'gone', 'same']) groups.set(g, await listOf(url, g));
  for (const n of c.posts.notComparable) {
    const list = await listOf(url, `nc-${n.side}-${n.reason}`);
    if (list.length !== n.count) wrong.push(`count of ${n.side} ${n.reason}`);
    groups.set(`nc-${n.side}-${n.reason}`, list);
  }
  const all = (f: (g: string) => boolean) => [...groups].filter(([g]) => f(g)).flatMap(([, l]) => l).sort().join();
  if (all((g) => ['edited', 'gone', 'same'].includes(g) || g.startsWith('nc-earlier')) !== [...sa.keys()].sort().join()) wrong.push('sum of the earlier');
  if (all((g) => ['edited', 'new', 'same'].includes(g) || g.startsWith('nc-later')) !== [...sb.keys()].sort().join()) wrong.push('sum of the later');

  for (const [g, list] of groups) {
    for (const k of list) {
      const [ch, id] = k.split(':') as [string, string];
      const m = chans.find((x) => x.id === ch)!.msgs.find((x) => x.id === Number(id))!;
      const [ra, rb] = [of(a, ch), of(b, ch)];
      if (g === 'new' && !(ra.length && ra.every((r) => m.at > r.at))) wrong.push(`new, but published ${iso(m.at)} before the reading ${ra.map((r) => iso(r.at))} ${k}`);
      if (g === 'gone') {
        if (!rb.some((r) => !visible(m, r.at))) wrong.push(`gone, but still there ${k}`);
        else if (!rb.some((r) => missedThere(r, m))) wrong.push(`gone, but not covered ${k}`);
      }
      if (g === 'edited' && sa.get(k) === sb.get(k)) wrong.push(`edited, the same ${k}`);
      if (g === 'same' && sa.get(k) !== sb.get(k)) wrong.push(`same, but edited ${k}`);
      if (g.startsWith('nc-')) {
        const other = g.startsWith('nc-earlier') ? rb : ra;
        const fits: Record<string, () => boolean> = {
          channel_once: () => !other.length,
          window: () => other.some((r) => m.at < r.since),
          limit: () => other.some((r) => !r.whole && m.id < Math.min(...r.seen)),
          not_returned: () => other.some((r) => m.at <= r.at && m.at >= r.since && !visible(m, r.at)),
          unknown: () => !recorded,
          older: () => !recorded,
        };
        const why = g.split('-')[2]!;
        if (!fits[why]!()) wrong.push(`the reason ${why} of ${g} isn't so ${k}`);
      }
      if (!recorded) continue;
      if (g.startsWith('nc-earlier') && rb.some((r) => missedThere(r, m))) wrong.push(`gone, but the app says ${g} ${k}`);
      if (g.startsWith('nc-later') && ra.length && ra.every((r) => m.at > r.at)) wrong.push(`new, but the app says ${g} ${k}`);
    }
  }

  for (const x of c.channels) {
    const [ra, rb] = [of(a, x.tgId), of(b, x.tgId)];
    const want = ra.length && rb.length ? 'both' : ra.length ? 'gone' : 'new';
    if (x.state !== want) wrong.push(`channel ${x.tgId} is ${x.state}, was ${want}`);
    if (x.why === 'not_recommended' && a.seeds?.includes(x.tgId) && b.seeds?.includes(x.tgId)) wrong.push(`the seed ${x.tgId} wasn't recommended`);
  }
  const quiet = !['new', 'edited', 'gone'].some((g) => groups.get(g)!.length);
  if (quiet !== c.headline.startsWith('Nothing')) wrong.push(`headline ${c.headline}`);
  if (c.headline === 'Nothing changed' && (sa.size !== sb.size || c.channels.some((x) => x.state !== 'both'))) wrong.push('nothing changed, though not all was comparable');
  return wrong;
}

async function newProject(big: boolean) {
  seeds = next(2) ? ['11', '12'] : ['11'];
  const { status, body } = await call<{ project: { id: string } }>('POST', '/api/projects', {
    name: 'Port news',
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'harbour life', coverage: ['the quay'], sections: ['What happened'], sourceNote: '', filterRules: [] },
    seeds: [{ tgId: '11', username: 'one', title: 'One', participants: 5000 }, ...(seeds[1] ? [{ tgId: '12', username: 'two', title: 'Two', participants: 5000 }] : [])],
    settings: settings(big),
  });
  expect(status, JSON.stringify(body)).toBeLessThan(300);
  return body.project.id;
}

const patch = async (id: string, body: object) => {
  const { app } = await import('./helpers/refreshApp.js');
  const res = await app.inject({ method: 'PATCH', url: `/api/projects/${id}`, payload: body });
  if (res.statusCode !== 200) throw new Error(res.body);
};
const link = (later: string, earlier: string) => setRefreshOf('collection', later, { id: earlier, name: null, createdAt: new Date().toISOString(), ...lineBefore('collection', earlier) });

/** As a converted collection: nobody recorded the limit, how far it read and, at times, the window. */
function forgetLimits(id: string) {
  getDb().prepare('DELETE FROM channel_readings WHERE collection_id = ?').run(id);
  const { snapshot: stored } = getDb().prepare('SELECT snapshot FROM collections WHERE id = ?').get(id) as { snapshot: string };
  const snapshot = JSON.parse(stored);
  snapshot.walk.postsPerChannel = { origin: 'unknown' };
  if (next(2)) snapshot.window = { hours: { origin: 'unknown' }, sinceUnix: { origin: 'unknown' } };
  getDb().prepare('UPDATE collections SET snapshot = ? WHERE id = ?').run(JSON.stringify(snapshot), id);
}

describe('what the app says of each post is what happened', () => {
  // Every third has merged collections, every fourth converted ones, every 25th channels of more than 400.
  it.each([2, 3, 4, 8, 12, 21, 30, 52, 75, 87, 126, 128])('history %i', { timeout: 60_000 }, async (seed) => {
    next = random(seed * 7919);
    log = [];
    const big = seed % 25 === 0;
    makeWorld(big);
    vi.setSystemTime(START);
    const id = await newProject(big);
    const problems: string[] = [];
    const merged = seed % 3 === 0;
    const first = await newWalk(id, next(3) === 0 ? 1 + next(3) : 0);
    if (!first.id) return;
    let start = first;
    if (merged) {
      pass((1 + next(4)) * DAY);
      await patch(id, { settings: settings(big) });
      const second = await newWalk(id, next(4) === 0 ? 1 : 0);
      const res = await call<{ runId: string }>('POST', `/api/projects/${id}/merge`, { collections: [{ id: first.id, name: 'p' }, { id: second.id, name: 'q' }] });
      if (res.status !== 202) return; // one of the two read no post
      start = { id: (await over(res.body.runId)).collectionId!, reads: [...first.reads, ...second.reads], seeds };
    }
    const all: { walked: Walked; recorded: boolean }[] = [{ walked: start, recorded: true }];
    for (let round = 0; round < 2; round++) {
      pass(next(5) * DAY + next(20) * HOUR + MINUTE);
      const last = all.at(-1)!.walked;
      const from = log.length;
      let made: Walked;
      if (merged || next(2)) {
        calls = 0;
        failAt = next(4) === 0 ? 2 + next(5) : -1;
        const view = await refresh(last.id, { channels: next(2) ? 'again' : 'same', window: next(2) ? 'same' : 'since' });
        failAt = -1;
        const results = view.steps.filter((s) => s.result?.kind === 'collection');
        if (view.state !== 'done' || !results.length) break;
        made = { id: results.at(-1)!.result!.id, reads: log.slice(from).filter((r) => r.ok), seeds };
      } else {
        await patch(id, { settings: settings(big) });
        made = await newWalk(id, next(3) === 0 ? 1 + next(3) : 0);
        if (!made.id) break;
        link(made.id, last.id);
      }
      all.push({ walked: made, recorded: true });
    }
    if (seed % 4 === 0 && !merged) {
      for (const x of all) {
        if (!next(2)) continue;
        forgetLimits(x.walked.id);
        x.recorded = false;
      }
    }
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const found = await judge(all[i]!.walked, all[j]!.walked, all[i]!.recorded && all[j]!.recorded);
        problems.push(...found.map((f) => `${i}/${j} ${f}`));
      }
    }
    expect(problems).toEqual([]);
  });
});
