import { beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { loadPipeline, type Pipeline } from './fixtures/bubble.js';
import type { JevVerdict } from '../src/shared/types.js';
import { appOf } from './helpers/appOf.js';

/** Search, as the lists of posts of a collection and of a selection answer it (#86). */

const KEPT: JevVerdict = { relevance: 0.9, signal: 0.8, kind: 'news', keep: true, reason: null };
const OFF_TOPIC: JevVerdict = { relevance: 0.1, signal: 0.2, kind: 'other', keep: false, reason: 'jev_off_topic' };
const FAILED: JevVerdict = { relevance: 0, signal: 0, kind: 'other', keep: false, reason: 'jev_error' };

let db: Pipeline['db'];
let app: FastifyInstance;
let projectId: string;

beforeAll(async () => {
  ({ db } = await loadPipeline());
  const { registerCollections } = await import('../src/server/api/collections.js');
  const { registerSelections } = await import('../src/server/selections/routes.js');
  const { registerCompare } = await import('../src/server/selections/compareRoutes.js');
  app = appOf(registerCollections, registerSelections, registerCompare);
  await app.ready();
  projectId = db.createProject({
    name: 'Tide pools',
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 't', exclusions: [] },
    seeds: [],
    settings: { depth: 1, lookbackHours: 24, postsPerChannel: 10, maxChannelsTotal: 10, maxSimilarPerChannel: 5, language: 'en' },
  }).id;
});

/** What becomes of a post in the selection: dropped by the prefilter, or Jev's answer. */
type Verdict = JevVerdict | 'too_short';

function walk(posts: { text: string; verdict: Verdict; channel?: string }[], finish = true) {
  const runId = db.createRun(projectId, db.emptyStats());
  const collectionId = db.collectionOfRun(runId);
  const selectionId = db.selectionOfRun(runId);
  db.insertPosts(
    collectionId,
    posts.map((p, i) => ({
      channelTgId: p.channel ?? '1', msgId: i + 1, date: 2_000_000_000 - i, text: p.text, views: 1, forwards: 0,
      isForward: false, hasMedia: false, links: [],
    })),
  );
  posts.forEach((p, i) => {
    const channel = p.channel ?? '1';
    if (p.verdict === 'too_short') return db.setPrefilterVerdict(selectionId, channel, i + 1, 'drop', 'too_short');
    db.setPrefilterVerdict(selectionId, channel, i + 1, 'keep', null);
    db.setJevVerdict(selectionId, channel, i + 1, p.verdict);
  });
  if (finish) db.finishWalk(runId);
  return { collectionId, selectionId };
}

const get = async (url: string) => (await app.inject({ method: 'GET', url })).json();
const q = (text: string) => `q=${encodeURIComponent(text)}`;
const found = (res: any) => res.posts.map((p: any) => p.msgId);

const POSTS = [
  { text: 'Ёлка в лесу', verdict: KEPT },
  { text: 'ЕЛКА на площади', verdict: OFF_TOPIC, channel: '2' },
  { text: 'ёлка', verdict: 'too_short' as const },
  { text: 'Новая елка', verdict: FAILED },
  { text: 'A canción', verdict: KEPT },
];

describe('a search in a selection', () => {
  it('gives the posts that contain the word, however it is spelled, and counts them by stage and reason', async () => {
    const { selectionId } = walk(POSTS);
    const res = await get(`/api/selections/${selectionId}/posts?${q('ЕЛКА')}`);
    expect(found(res)).toEqual([1, 2, 3, 4]);
    expect(res.total).toBe(4);
    expect(res.counts.stages).toEqual({ read: 4, droppedByPrefilter: 1, withoutAnswer: 1, droppedByJev: 1, kept: 1 });
    expect(res.counts.reasons).toEqual([
      { reason: 'jev_error', count: 1 },
      { reason: 'jev_off_topic', count: 1 },
      { reason: 'too_short', count: 1 },
    ]);
    expect(res.counts.channels.map((c: any) => [c.tgId, c.count])).toEqual([['1', 3], ['2', 1]]);
  });

  it('works with the other filters and with paging', async () => {
    const { selectionId } = walk(POSTS);
    const url = `/api/selections/${selectionId}/posts?${q('елка')}`;
    expect(found(await get(`${url}&stage=kept`))).toEqual([1]);
    expect(found(await get(`${url}&reason=too_short`))).toEqual([3]);
    expect(found(await get(`${url}&channel=2`))).toEqual([2]);
    expect(found(await get(`${url}&from=${2_000_000_000 - 1}`))).toEqual([1, 2]);
    const first = await get(`${url}&limit=3`);
    expect(found(first)).toEqual([1, 2, 3]);
    expect(found(await get(`${url}&limit=3&after=${first.next}`))).toEqual([4]);
  });

  it('says what the selection did with all matching posts, whatever stage or reason is chosen', async () => {
    const { selectionId } = walk(POSTS);
    const url = `/api/selections/${selectionId}/posts?${q('елка')}`;
    const all = {
      stages: { read: 4, droppedByPrefilter: 1, withoutAnswer: 1, droppedByJev: 1, kept: 1 },
      reasons: [
        { reason: 'jev_error', count: 1 },
        { reason: 'jev_off_topic', count: 1 },
        { reason: 'too_short', count: 1 },
      ],
    };
    for (const choice of ['', '&stage=kept', '&stage=dropped_jev', '&reason=too_short', '&stage=kept&reason=too_short']) {
      expect((await get(url + choice)).counts.matching, choice).toEqual(all);
    }
    expect((await get(`${url}&stage=kept&channel=2`)).counts.matching).toEqual({
      stages: { read: 1, droppedByPrefilter: 0, withoutAnswer: 0, droppedByJev: 1, kept: 0 },
      reasons: [{ reason: 'jev_off_topic', count: 1 }],
    });
    expect((await get(`/api/selections/${selectionId}/posts`)).counts.matching).toBeNull();
  });

  it('is no search when nothing but spaces or marks was typed', async () => {
    const { selectionId } = walk(POSTS);
    for (const nothing of ['', '  ', '«»', '‏']) {
      expect((await get(`/api/selections/${selectionId}/posts?${q(nothing)}`)).total).toBe(5);
    }
  });

  it('takes what was typed as text', async () => {
    const { selectionId } = walk(POSTS);
    for (const typed of ["' OR 1=1 --", '.*', '%', '_', '(']) {
      const res = await app.inject({ method: 'GET', url: `/api/selections/${selectionId}/posts?${q(typed)}` });
      expect([res.statusCode, res.json().total], typed).toEqual([200, 0]);
    }
  });
});

describe('a search in a collection', () => {
  it('gives the matching posts, from this collection only', async () => {
    walk(POSTS);
    const { collectionId } = walk([{ text: 'Cancion', verdict: KEPT }, { text: 'other', verdict: KEPT }]);
    const res = await get(`/api/collections/${collectionId}/posts?${q('canción')}`);
    expect(found(res)).toEqual([1]);
    expect(res.total).toBe(1);
    expect(res.counts.stages).toBeNull();
    expect(res.counts.matching).toBeNull();
  });

  it('sees posts that the walk read after an earlier search', async () => {
    const { collectionId } = walk([{ text: 'crab', verdict: KEPT }], false);
    const url = `/api/collections/${collectionId}/posts?${q('crab')}`;
    expect((await get(url)).total).toBe(1);
    db.insertPosts(collectionId, [{ channelTgId: '1', msgId: 99, date: 1, text: 'CRAB', views: 1, forwards: 0, isForward: false, hasMedia: false, links: [] }]);
    expect((await get(url)).total).toBe(2);
  });
});

describe('a search in two selections compared', () => {
  it('gives the matching posts of the chosen group, and says how many are in each', async () => {
    const { selectionId } = walk(POSTS);
    const url = `/api/compare/${selectionId}/${selectionId}/posts?${q('елка')}`;
    const all = await get(url);
    expect(found(all)).toEqual([1, 2, 3, 4]);
    const kept = await get(`${url}&group=both`);
    expect([found(kept), kept.total]).toEqual([[1], 1]);
    expect(kept.counts.matching.groups).toEqual({ read: 4, both: 1, onlyFirst: 0, onlySecond: 0, withoutAnswer: 1, neither: 2 });
    const first = await get(`${url}&limit=3`);
    expect(found(await get(`${url}&limit=3&after=${first.next}`))).toEqual([4]);
  });
});
