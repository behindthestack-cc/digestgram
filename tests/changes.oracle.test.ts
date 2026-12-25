// Every post of the two collections is in exactly one group (#163), against an oracle that knows what
// the fake Telegram did: which posts it published, edited and removed, and what each walk could see.
import { describe, expect, it } from 'vitest';
import { call, refresh } from './helpers/refreshApp.js';
import { portProject, rows, telegram, walk, type Channel, type Message } from './helpers/refreshWorld.js';
import type { Changes } from '../src/shared/changes.js';

const WORDS = ['cranes', 'ferries', 'salmon', 'timber', 'lighthouse', 'customs', 'dredging', 'icebreaker', 'warehouse', 'pilot boats', 'shipyard', 'tide tables'];
const textOf = (c: string, n: number) =>
  `Report ${n} from ${c}: the ${WORDS[n % 12]} of the port were discussed by ${WORDS[(n * 5 + 3) % 12]} people who want ${WORDS[(n * 7 + 1) % 12]} number ${n * 137} moved.`;

/** A small repeatable random number. */
function random(seed: number) {
  let s = seed;
  return (below: number) => (s = (s * 1103515245 + 12345) % 2147483648) % below;
}

const msg = (c: string, id: number, service = false): Message => ({
  id,
  text: service ? '' : textOf(c, id),
  date: Math.floor(Date.now() / 1000) - (400 - id) * 3600,
  ...(service ? { service: true as const } : {}),
});

describe('every post is in one group', () => {
  it.each([1, 2, 3, 4, 5, 6])('as the fake Telegram did it, seed %i', async (seed) => {
    const next = random(seed);
    const names = ['alpha', 'beta', 'gamma'];
    const make = (username: string, i: number): Channel => ({
      tgId: String(11 + i),
      username,
      title: username,
      similar: i === 0 ? ['beta', 'gamma'] : [],
      posts: Array.from({ length: 14 + next(10) }, (_, n) => msg(username, n + 100, next(8) === 0)),
    });
    telegram.channels = names.map(make);
    const limit = 10 + next(8);
    const projectId = await portProject({ postsPerChannel: limit });
    const first = await walk(projectId);
    const removed = new Set<string>();
    const edited = new Set<string>();
    const published = new Set<string>();
    for (const c of telegram.channels) {
      for (const p of c.posts) {
        if (p.service) continue;
        const dice = next(10);
        if (dice === 0) removed.add(`${c.tgId}:${p.id}`);
        else if (dice === 1) {
          p.text = `${p.text} Corrected.`;
          edited.add(`${c.tgId}:${p.id}`);
        }
      }
      c.posts = c.posts.filter((p) => !removed.has(`${c.tgId}:${p.id}`));
      const top = Math.max(...c.posts.map((p) => p.id), 100);
      for (let n = 1; n <= next(4); n++) {
        c.posts.push({ ...msg(c.username!, top + n), date: Math.floor(Date.now() / 1000) });
        published.add(`${c.tgId}:${top + n}`);
      }
    }

    const view = await refresh(first.collectionId);
    const second = view.steps.filter((s) => s.result?.kind === 'collection').at(-1)!.result!.id;
    const got = (await call<{ changes: Changes }>('GET', `/api/changes/${first.collectionId}/${second}`)).body.changes;

    const stored = (id: string) => new Map(rows<{ k: string; text: string }>("SELECT channel_tg_id || ':' || msg_id AS k, text FROM collection_posts WHERE collection_id = ?", id).map((r) => [r.k, r.text]));
    const [a, b] = [stored(first.collectionId), stored(second)];
    const both = [...a.keys()].filter((k) => b.has(k));
    const missing = [...a.keys()].filter((k) => !b.has(k));
    const came = [...b.keys()].filter((k) => !a.has(k));

    // The sums: every post of each collection once.
    const notComparable = (side: string) => got.posts.notComparable.filter((n) => n.side === side).reduce((n, c) => n + c.count, 0);
    expect(got.posts.same + got.posts.edited + got.posts.gone + notComparable('earlier')).toBe(a.size);
    expect(got.posts.same + got.posts.edited + got.posts.new + notComparable('later')).toBe(b.size);
    // What the fake Telegram did, and what the second walk could see of it: all of a channel that had no
    // more messages than the limit, else its newest ones.
    const couldSee = (k: string) => {
      const [tgId, id] = k.split(':') as [string, string];
      const ids = telegram.channels.find((c) => c.tgId === tgId)!.posts.map((p) => p.id).sort((x, y) => y - x);
      return ids.length < limit || Number(id) >= ids[limit - 1]!;
    };
    expect(got.posts.edited).toBe(both.filter((k) => edited.has(k)).length);
    expect(got.posts.same).toBe(both.filter((k) => !edited.has(k)).length);
    expect(got.posts.gone).toBe(missing.filter((k) => removed.has(k) && couldSee(k)).length);
    expect(got.posts.new).toBe(came.filter((k) => published.has(k)).length);
  });
});
