import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { loadPipeline, type Pipeline } from './fixtures/bubble.js';
import { appOf } from './helpers/appOf.js';

/** What the Compare page asks for: two selections of one collection, group by group (#87). */

type State = 'kept' | 'jev_dropped' | 'prefilter_dropped' | 'jev_error' | 'jev_refusal' | 'no_jev' | 'unjudged';
const STATES: State[] = ['kept', 'jev_dropped', 'prefilter_dropped', 'jev_error', 'jev_refusal', 'no_jev', 'unjudged'];
const unanswered = (s: State) => ['jev_error', 'jev_refusal', 'no_jev', 'unjudged'].includes(s);
const REASON: Partial<Record<State, string>> = {
  jev_dropped: 'jev_off_topic',
  prefilter_dropped: 'too_short',
  jev_error: 'jev_error',
  jev_refusal: 'jev_refusal',
};

/** The group of a post with these states, as the ticket words it. */
function groupOf(a: State, b: State): string {
  if (unanswered(a) || unanswered(b)) return 'no_answer';
  if (a === 'kept' && b === 'kept') return 'both';
  if (a === 'kept') return 'only_first';
  if (b === 'kept') return 'only_second';
  return 'neither';
}
const GROUPS = ['both', 'only_first', 'only_second', 'no_answer', 'neither'];

/** A small seeded generator, so that a failure can be repeated. */
function random(seed: number) {
  let x = seed;
  return (n: number) => {
    x = (x * 48271) % 2147483647;
    return x % n;
  };
}

let db: Pipeline['db'];
let app: FastifyInstance;
let projectId: string;

beforeAll(async () => {
  ({ db } = await loadPipeline());
  const { registerSelections } = await import('../src/server/selections/routes.js');
  const { registerCompare } = await import('../src/server/selections/compareRoutes.js');
  app = appOf(registerSelections, registerCompare);
  await app.ready();
  projectId = db.createProject({
    name: 'Tide pools',
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 't', exclusions: [] },
    seeds: [],
    settings: { depth: 1, lookbackHours: 24, postsPerChannel: 10, maxChannelsTotal: 10, maxSimilarPerChannel: 5, language: 'en' },
  }).id;
});
afterAll(async () => {
  await app.close();
});

interface Made {
  msgId: number;
  channel: string;
  date: number;
  first: State;
  second: State;
}

function judge(selectionId: string, post: Made, state: State) {
  if (state === 'unjudged') return;
  if (state === 'prefilter_dropped') return db.setPrefilterVerdict(selectionId, post.channel, post.msgId, 'drop', 'too_short');
  db.setPrefilterVerdict(selectionId, post.channel, post.msgId, 'keep', null);
  if (state === 'no_jev') return;
  const keep = state === 'kept';
  db.setJevVerdict(selectionId, post.channel, post.msgId, {
    relevance: keep ? 0.9 : 0.1,
    signal: keep ? 0.8 : 0.2,
    kind: null,
    keep,
    reason: REASON[state] ?? null,
  });
}

/** A collection of `n` posts in three channels, and two selections of it with the states `pick` gives. */
function pair(n: number, pick: (i: number) => [State, State]) {
  const runId = db.createRun(projectId, db.emptyStats());
  const collectionId = db.collectionOfRun(runId);
  const posts: Made[] = Array.from({ length: n }, (_, i) => {
    const [first, second] = pick(i);
    // Two posts to a date, so that pages fall between posts of one date.
    return { msgId: i + 1, channel: String(1 + (i % 3)), date: 2_000_000_000 - Math.floor(i / 2), first, second };
  });
  db.insertPosts(
    collectionId,
    posts.map((p) => ({
      channelTgId: p.channel, msgId: p.msgId, date: p.date, text: `post ${p.msgId}`, views: 1, forwards: 0,
      isForward: false, hasMedia: false, links: [],
    })),
  );
  const a = db.selectionOfRun(runId);
  const b = db.createSelection(collectionId);
  for (const post of posts) {
    judge(a, post, post.first);
    judge(b, post, post.second);
  }
  return { collectionId, a, b, posts };
}

const get = async (url: string) => (await app.inject({ method: 'GET', url })).json();
const key = (p: { channel?: string; channelTgId?: string; msgId: number }) => `${p.channelTgId ?? p.channel}:${p.msgId}`;

async function paged(url: string, limit: number): Promise<any[]> {
  const join = url.includes('?') ? '&' : '?';
  const posts: any[] = [];
  let after: string | null = null;
  do {
    const res: any = await get(`${url}${join}limit=${limit}${after ? `&after=${after}` : ''}`);
    posts.push(...res.posts);
    after = res.next;
  } while (after !== null);
  return posts;
}

const expectedCounts = (posts: Made[]) => {
  const n = (g: string) => posts.filter((p) => groupOf(p.first, p.second) === g).length;
  return { read: posts.length, both: n('both'), onlyFirst: n('only_first'), onlySecond: n('only_second'), withoutAnswer: n('no_answer'), neither: n('neither') };
};

const generated = (seed: number) => {
  const next = random(seed);
  return pair(40, () => [STATES[next(STATES.length)]!, STATES[next(STATES.length)]!]);
};

describe('the groups of two selections', () => {
  it('equal those of plain sets for generated pairs, and their sizes add up', async () => {
    for (const seed of [3, 17, 2026]) {
      const { a, b, posts } = generated(seed);
      const { compare } = await get(`/api/compare/${a}/${b}`);
      expect(compare.groups).toEqual(expectedCounts(posts));
      const { both, onlyFirst, onlySecond, withoutAnswer, neither, read } = compare.groups;
      expect(both + onlyFirst + onlySecond + withoutAnswer + neither).toBe(read);
      for (const group of GROUPS) {
        const some = await paged(`/api/compare/${a}/${b}/posts?group=${group}`, 3);
        expect(some.map(key).sort()).toEqual(posts.filter((p) => groupOf(p.first, p.second) === group).map(key).sort());
      }
    }
  });

  it('gives every post once, newest first, with the verdicts of both selections', async () => {
    const { a, b, posts } = generated(5);
    const all = await paged(`/api/compare/${a}/${b}/posts`, 7);
    expect(all.map(key).sort()).toEqual(posts.map(key).sort());
    expect(all.map((p) => p.date)).toEqual(all.map((p) => p.date).sort((x, y) => y - x));
    for (const p of all) {
      const made = posts.find((m) => key(m) === key(p))!;
      expect(p.verdict).toBeNull();
      expect(p.compared.group).toBe(groupOf(made.first, made.second));
      for (const side of ['first', 'second'] as const) {
        const { stage, reason } = p.compared[side];
        expect(stage === 'kept').toBe(made[side] === 'kept');
        expect(stage === 'no_answer').toBe(unanswered(made[side]));
        expect(reason).toBe(REASON[made[side]] ?? null);
        if (made[side] === 'kept') expect(p.compared[side].jev).toMatchObject({ relevance: 0.9, signal: 0.8 });
      }
    }
  });

  it('filters by channel and by a reason of either selection, and counts what each choice gives', async () => {
    const { a, b, posts } = generated(11);
    const url = `/api/compare/${a}/${b}/posts`;
    const { counts } = await get(url);
    for (const reason of new Set(Object.values(REASON))) {
      const of = posts.filter((p) => REASON[p.first] === reason || REASON[p.second] === reason);
      expect((await paged(`${url}?reason=${reason}`, 200)).map(key).sort()).toEqual(of.map(key).sort());
      expect(counts.reasons.find((r: any) => r.reason === reason)?.count ?? 0).toBe(of.length);
    }
    const channel = posts.filter((p) => p.channel === '2');
    const res = await get(`${url}?channel=2&group=neither&limit=200`);
    expect(res.posts.map(key).sort()).toEqual(channel.filter((p) => groupOf(p.first, p.second) === 'neither').map(key).sort());
    expect(res.total).toBe(res.posts.length);
    // The group counts ignore the group chosen, and follow the channel.
    expect(res.counts.groups).toEqual(expectedCounts(channel));
    expect(res.counts.stages).toBeNull();
    expect(counts.channels.reduce((n: number, c: any) => n + c.count, 0)).toBe(posts.length);
  });

  it('shows no difference for a selection compared with itself', async () => {
    const { a, posts } = generated(9);
    const { compare } = await get(`/api/compare/${a}/${a}`);
    expect(compare.groups).toMatchObject({ onlyFirst: 0, onlySecond: 0, read: posts.length });
    expect(compare.fields.filter((f: any) => f.status === 'different')).toEqual([]);
  });
});

describe('what cannot be compared', () => {
  it('refuses selections of different collections with a sentence, and unknown ones', async () => {
    const one = generated(1);
    const other = generated(2);
    for (const url of [`/api/compare/${one.a}/${other.a}`, `/api/compare/${one.a}/${other.a}/posts`]) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(400);
      expect(res.json().error, url).toMatch(/different collections/);
    }
    for (const url of [`/api/compare/${one.a}/nothing`, `/api/compare/nothing/${one.a}`, `/api/compare/${one.a}/nothing/posts`]) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(404);
      expect(res.json().error, url).toBe('Selection not found.');
    }
  });

  it('refuses a bad filter', async () => {
    const { a, b } = generated(4);
    for (const q of ['group=lost', 'stage=kept', 'reason=no%20such', 'limit=0']) {
      expect((await app.inject({ method: 'GET', url: `/api/compare/${a}/${b}/posts?${q}` })).statusCode, q).toBe(400);
    }
    expect((await app.inject({ method: 'GET', url: `/api/selections/${a}/posts?group=both` })).statusCode).toBe(400);
  });
});
