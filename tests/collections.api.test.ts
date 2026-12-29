import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildFrozenDb } from './helpers/frozenDb.js';
import { appOf } from './helpers/appOf.js';

/** What the pages of collections and selections ask for, answered on the frozen database (#83). */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-collections-api-'));
buildFrozenDb(tmp).close();
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  JSON.stringify({ storage: { dbPath: path.join(tmp, 'frozen.sqlite'), sessionPath: path.join(tmp, 'telegram.session') } }),
);

let app: FastifyInstance;
let getDb: () => import('node:sqlite').DatabaseSync;

beforeAll(async () => {
  ({ getDb } = await import('../src/server/db.js'));
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerRuns } = await import('../src/server/api/runs.js');
  const { registerCollections } = await import('../src/server/api/collections.js');
  const { registerSelections } = await import('../src/server/selections/routes.js');
  app = appOf(registerProjects, registerRuns, registerCollections, registerSelections);
  await app.ready();
});
afterAll(async () => {
  await app.close();
  getDb().close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const get = async (url: string) => (await app.inject({ method: 'GET', url })).json();
const statusOf = async (url: string) => (await app.inject({ method: 'GET', url })).statusCode;
const column = (sql: string, ...params: string[]) =>
  getDb().prepare(sql).all(...params).map((r) => Object.values(r)[0] as string).sort();

const projectIds = async () => (await get('/api/projects')).projects.map((p: { id: string }) => p.id) as string[];
/** Those with posts: the many runs that failed before a post was read have nothing to page. */
const selectionIds = () =>
  column('SELECT id FROM selections s WHERE EXISTS (SELECT 1 FROM collection_posts p WHERE p.collection_id = s.collection_id)');
const collectionIds = () => column('SELECT id FROM collections c WHERE EXISTS (SELECT 1 FROM collection_posts p WHERE p.collection_id = c.id)');

describe('the collections of a project', () => {
  it('lists every collection, selection and digest of each project exactly once', async () => {
    for (const projectId of await projectIds()) {
      const res = await get(`/api/projects/${projectId}/collections`);
      const selections = res.collections.flatMap((c: any) => c.selections);
      const digests = [...selections.flatMap((s: any) => s.digests), ...res.digestsWithoutSelection];
      expect(res.collections.map((c: any) => c.id).sort()).toEqual(
        column('SELECT id FROM collections WHERE project_id = ?', projectId),
      );
      expect(selections.map((s: any) => s.id).sort()).toEqual(
        column('SELECT s.id FROM selections s JOIN collections c ON c.id = s.collection_id WHERE c.project_id = ?', projectId),
      );
      expect(digests.map((d: any) => d.id).sort()).toEqual(column('SELECT id FROM digests WHERE project_id = ?', projectId));
    }
  });

  it('gives each run its collection, selection and analysis', async () => {
    const { runs } = await get('/api/runs');
    for (const run of runs) {
      expect(await statusOf(`/api/collections/${run.collectionId}`)).toBe(200);
      expect(await statusOf(`/api/selections/${run.selectionId}`)).toBe(200);
      expect(run).toHaveProperty('analysisId');
    }
  });

  it('answers 404 with a sentence for an unknown id', async () => {
    for (const url of ['/api/projects/x/collections', '/api/collections/x', '/api/collections/x/posts', '/api/selections/x', '/api/selections/x/posts']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(404);
      expect(res.json().error, url).toMatch(/not found\.$/);
    }
  });
});

/** Every post of a list, a page at a time. */
async function paged(url: string, limit: number): Promise<any[]> {
  const join = url.includes('?') ? '&' : '?';
  const posts: any[] = [];
  let after: string | null = null;
  do {
    const res: any = await get(`${url}${join}limit=${limit}${after ? `&after=${after}` : ''}`);
    expect(res.posts.length).toBeLessThanOrEqual(limit);
    posts.push(...res.posts);
    after = res.next;
  } while (after !== null);
  return posts;
}

const key = (p: any) => `${p.channelTgId}:${p.msgId}`;

// Page by page through every list of the database: slow when the machine is busy.
const SLOW = { timeout: 60_000 };

describe('the posts of a selection', SLOW, () => {
  it('pages through every post exactly once, newest first and always in the same order', async () => {
    for (const id of selectionIds()) {
      const url = `/api/selections/${id}/posts`;
      const all = await paged(url, 200);
      const [{ n }] = getDb()
        .prepare('SELECT count(*) AS n FROM selections s JOIN collection_posts p ON p.collection_id = s.collection_id WHERE s.id = ?')
        .all(id) as [{ n: number }];
      expect(new Set(all.map(key)).size).toBe(n);
      expect(all).toHaveLength(n);
      expect(all.map((p) => p.date)).toEqual(all.map((p) => p.date).sort((a, b) => b - a));
      // Small pages fall between posts of one date; they must neither skip nor repeat any.
      expect((await paged(url, 3)).map(key)).toEqual(all.map(key));
      expect((await get(url)).total).toBe(n);
    }
  });

  it('has the stages add up to the posts read, and each stage filter gives its posts', async () => {
    for (const id of selectionIds()) {
      const url = `/api/selections/${id}/posts`;
      const all = await paged(url, 200);
      const { stages } = (await get(`/api/selections/${id}`)).selection;
      expect(stages.droppedByPrefilter + stages.withoutAnswer + stages.droppedByJev + stages.kept).toBe(stages.read);
      expect(stages.read).toBe(all.length);
      const byStage = { dropped_prefilter: stages.droppedByPrefilter, no_answer: stages.withoutAnswer, dropped_jev: stages.droppedByJev, kept: stages.kept };
      for (const [stage, count] of Object.entries(byStage)) {
        const some = await paged(`${url}?stage=${stage}`, 4);
        expect(some.map(key)).toEqual(all.filter((p) => p.verdict.stage === stage).map(key));
        expect(some).toHaveLength(count);
        expect((await get(`${url}?stage=${stage}`)).total).toBe(count);
      }
    }
  });

  it('calls a post without an answer only when Jev gave none, never a drop', async () => {
    for (const id of selectionIds()) {
      for (const p of await paged(`/api/selections/${id}/posts`, 200)) {
        const { stage, jev, reason } = p.verdict;
        if (stage === 'dropped_jev') expect(jev.keep).toBe(false);
        if (reason === 'jev_error' || reason === 'jev_refusal') expect(stage).toBe('no_answer');
        if (stage === 'kept') expect(jev.keep).toBe(true);
      }
    }
  });

  it('filters by reason, channel and date, and counts what each choice would give', async () => {
    for (const id of selectionIds()) {
      const url = `/api/selections/${id}/posts`;
      const all = await paged(url, 200);
      const { counts } = await get(url);
      for (const { reason, count } of counts.reasons) {
        const some = await paged(`${url}?reason=${reason}`, 200);
        expect(some.map(key)).toEqual(all.filter((p) => p.verdict.reason === reason).map(key));
        expect(some).toHaveLength(count);
      }
      for (const { tgId, count } of counts.channels) {
        const some = await paged(`${url}?channel=${tgId}`, 200);
        expect(some.map(key)).toEqual(all.filter((p) => p.channelTgId === tgId).map(key));
        expect(some).toHaveLength(count);
      }
      if (all.length === 0) continue;
      const from = all[Math.floor(all.length * 0.7)].date;
      const to = all[Math.floor(all.length * 0.2)].date;
      const inside = all.filter((p) => p.date >= from && p.date <= to);
      const res = await get(`${url}?from=${from}&to=${to}&limit=200`);
      expect(res.posts.map(key)).toEqual(inside.map(key));
      expect(res.counts.stages.kept).toBe(inside.filter((p) => p.verdict.stage === 'kept').length);
      // A choice of its own doesn't narrow its own counts: the other choices stay visible.
      const kept = await get(`${url}?stage=kept`);
      expect(kept.counts.stages).toEqual(counts.stages);
      expect(kept.counts.channels.reduce((n: number, c: any) => n + c.count, 0)).toBe(kept.total);
    }
  });

  it('refuses a bad filter with 400', async () => {
    const id = selectionIds()[0];
    for (const q of ['stage=lost', 'reason=no%20such', 'from=yesterday', 'to=1.5', 'limit=0', 'limit=999', 'after=nonsense']) {
      expect(await statusOf(`/api/selections/${id}/posts?${q}`), q).toBe(400);
    }
  });
});

describe('the posts of a collection', SLOW, () => {
  it('are all its posts, without the verdicts of a selection', async () => {
    for (const id of collectionIds()) {
      const all = await paged(`/api/collections/${id}/posts`, 3);
      expect(all).toHaveLength(Number(column('SELECT count(*) FROM collection_posts WHERE collection_id = ?', id)[0]));
      expect(all.every((p) => p.verdict === null)).toBe(true);
    }
  });

  it('refuses the filters that need a selection', async () => {
    const id = collectionIds()[0];
    expect(await statusOf(`/api/collections/${id}/posts?stage=kept`)).toBe(400);
    expect(await statusOf(`/api/collections/${id}/posts?reason=too_short`)).toBe(400);
  });
});

describe('a collection', SLOW, () => {
  it('says what was read, what had no text, and how its own selection fared', async () => {
    for (const id of collectionIds()) {
      const { collection } = await get(`/api/collections/${id}`);
      const all = await paged(`/api/collections/${id}/posts`, 200);
      expect(collection.counts.read).toBe(all.length);
      expect(collection.counts.withoutText).toBe(all.filter((p) => p.text.trim() === '').length);
      expect(collection.selections.map((s: any) => s.id)).toContain(collection.counts.selectionId);
      expect(collection.counts.droppedByPrefilter + collection.counts.judged).toBeLessThanOrEqual(all.length);
      expect(collection.channels).toEqual(expect.any(Array));
      expect(collection.snapshot.walkTopic.topicStatement.origin).toMatch(/recorded|reconstructed|unknown/);
    }
  });
});

describe('a digest whose selection is not known', () => {
  it('is listed under its project, apart from the collections, with what it cost as a whole run', async () => {
    const [projectId] = await projectIds();
    getDb()
      .prepare(
        `INSERT INTO digests (id, project_id, run_id, title, subtitle, summary, html, doc_json, meta_json, created_at)
         VALUES ('dig_old', ?, 'run_gone', 'Old digest', '', '', '', '{}', '{"costUsd":0.5,"postsInDigest":7}', '2025-01-01T00:00:00.000Z')`,
      )
      .run(projectId!);
    const res = await get(`/api/projects/${projectId}/collections`);
    expect(res.digestsWithoutSelection).toContainEqual({
      id: 'dig_old', title: 'Old digest', createdAt: '2025-01-01T00:00:00.000Z', posts: 7, costUsd: null, runCostUsd: 0.5,
    });
    const inCollections = res.collections.flatMap((c: any) => c.selections.flatMap((s: any) => s.digests.map((d: any) => d.id)));
    expect(inCollections).not.toContain('dig_old');
  });
});

describe('the walk thresholds of a collection that did not store them', () => {
  it("are the first selection's, marked as reconstructed", async () => {
    const [row] = getDb().prepare('SELECT s.id, s.collection_id, s.snapshot FROM selections s ORDER BY s.created_at, s.id LIMIT 1').all() as any[];
    const snapshot = JSON.parse(row.snapshot);
    snapshot.thresholds = { relevanceThreshold: { origin: 'recorded', recorded: 0.61 }, minSignal: { origin: 'unknown' } };
    getDb().prepare('UPDATE selections SET snapshot = ? WHERE id = ?').run(JSON.stringify(snapshot), row.id);
    const { walkThresholds } = (await get(`/api/collections/${row.collection_id}`)).collection.snapshot;
    expect(walkThresholds.relevanceThreshold).toMatchObject({ origin: 'reconstructed', reconstructed: 0.61 });
    expect(walkThresholds.relevanceThreshold.from).toContain('first selection');
    expect(walkThresholds.minSignal).toEqual({ origin: 'unknown' });
  });
});

describe('the comments and reactions of a post', () => {
  it('are in every list, unknown where they were not stored', async () => {
    const id = collectionIds()[0]!;
    getDb().prepare("UPDATE collection_posts SET comments = 'none', reactions_json = '[]' WHERE id = (SELECT max(id) FROM collection_posts WHERE collection_id = ?)").run(id);
    const posts = await paged(`/api/collections/${id}/posts`, 200);
    expect(posts.filter((p) => p.comments === 'none')).toEqual([expect.objectContaining({ reactions: [] })]);
    expect(posts.filter((p) => p.comments === 'unknown' && p.reactions === 'unknown')).toHaveLength(posts.length - 1);
  });
});

describe('a selection that is being made', SLOW, () => {
  const ONE_DATE = 1_772_000_000;
  const CHANNELS = ['-1001', '-1002', '-1003'];
  let selectionId: string;
  let collectionId: string;

  /** 120 posts, 40 of one date, over three channels; the last ones are not judged yet. */
  beforeAll(async () => {
    const db = await import('../src/server/db.js');
    const runId = db.createRun((await projectIds())[0]!, db.emptyStats());
    collectionId = db.collectionOfRun(runId);
    selectionId = db.selectionOfRun(runId);
    const posts = Array.from({ length: 120 }, (_, i) => ({
      channelTgId: CHANNELS[i % 3]!, msgId: i, date: ONE_DATE + (i % 3 === i % 4 ? 0 : i % 5), text: i % 10 === 0 ? '\n  ' : `Post ${i}`,
      views: 0, forwards: 0, isForward: false, hasMedia: false, links: [],
    }));
    db.insertPosts(collectionId, posts);
    const answer = { relevance: 0.5, signal: 0.5, kind: null };
    for (const p of posts.slice(0, 100)) {
      const reason = p.text.trim() === '' ? 'no_text' : p.msgId % 7 === 0 ? 'too_short' : null;
      db.setPrefilterVerdict(selectionId, p.channelTgId, p.msgId, reason ? 'drop' : 'keep', reason);
      if (reason || p.msgId > 90) continue;
      const without = p.msgId % 11 === 0 ? 'jev_error' : p.msgId % 13 === 0 ? 'jev_refusal' : null;
      const dropped = p.msgId % 2 === 0 ? 'jev_off_topic' : null;
      db.setJevVerdict(selectionId, p.channelTgId, p.msgId, { ...answer, keep: !without && !dropped, reason: without ?? dropped });
    }
  });

  it('counts a post that waits for its verdict as without an answer, and the stages still add up', async () => {
    const { selection } = await get(`/api/selections/${selectionId}`);
    const { read, droppedByPrefilter, withoutAnswer, droppedByJev, kept } = selection.stages;
    expect(selection.status).toBe('being_made');
    expect(read).toBe(120);
    expect(droppedByPrefilter + withoutAnswer + droppedByJev + kept).toBe(read);
    const waiting = (await paged(`/api/selections/${selectionId}/posts?stage=no_answer`, 200)).filter((p) => p.verdict.jev === null);
    expect(waiting.length).toBeGreaterThanOrEqual(20);
  });

  it('counts anew while verdicts are added, and stays as it is afterwards', async () => {
    const db = await import('../src/server/db.js');
    const withoutAnswer = async () => (await get(`/api/selections/${selectionId}`)).selection.stages.withoutAnswer;
    const before = await withoutAnswer();
    db.setPrefilterVerdict(selectionId, CHANNELS[119 % 3]!, 119, 'drop', 'too_short');
    expect(await withoutAnswer()).toBe(before - 1);
  });

  it('gives with every filter combined the posts that all of them allow, in pages across posts of one date', async () => {
    const url = `/api/selections/${selectionId}/posts`;
    const all = await paged(url, 200);
    expect(all.filter((p) => p.date === ONE_DATE).length).toBeGreaterThan(30);
    expect((await paged(url, 7)).map(key)).toEqual(all.map(key));
    let compared = 0;
    for (const stage of ['dropped_prefilter', 'no_answer', 'dropped_jev', 'kept']) {
      for (const reason of ['', 'too_short', 'no_text', 'jev_off_topic', 'jev_error', 'jev_refusal']) {
        for (const channel of ['', ...CHANNELS]) {
          const q = `stage=${stage}&reason=${reason}&channel=${channel}&from=${ONE_DATE}&to=${ONE_DATE + 2}`;
          const expected = all.filter(
            (p) => p.verdict.stage === stage && (!reason || p.verdict.reason === reason) && (!channel || p.channelTgId === channel) && p.date <= ONE_DATE + 2,
          );
          expect((await paged(`${url}?${q}`, 2)).map(key), q).toEqual(expected.map(key));
          expect((await get(`${url}?${q}`)).total, q).toBe(expected.length);
          if (expected.length > 0) compared++;
        }
      }
    }
    expect(compared).toBeGreaterThan(20);
  });

  it('counts a post of nothing but blanks and line breaks as without text, as the prefilter does', async () => {
    expect((await get(`/api/collections/${collectionId}`)).collection.counts.withoutText).toBe(12);
  });
});

describe('a selection made with Jev off', () => {
  it('has no post that Jev judged', async () => {
    const [row] = getDb()
      .prepare(`SELECT s.id, s.collection_id, s.snapshot FROM selections s JOIN selection_posts v ON v.selection_id = s.id WHERE v.jev_json IS NOT NULL AND s.snapshot IS NOT NULL LIMIT 1`)
      .all() as any[];
    const judged = async () => (await get(`/api/collections/${row.collection_id}`)).collection.counts.judged;
    expect(await judged()).toBeGreaterThan(0);
    const snapshot = JSON.parse(row.snapshot);
    snapshot.jev.enabled = { origin: 'recorded', recorded: false };
    getDb().prepare('UPDATE selections SET snapshot = ? WHERE id = ?').run(JSON.stringify(snapshot), row.id);
    expect(await judged()).toBe(0);
  });
});
