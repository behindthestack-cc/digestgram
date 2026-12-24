import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { convertFrozenDb } from './helpers/frozenDb.js';

/** What the pages of collections and selections ask for, answered on the frozen database (#83). */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-collections-api-'));
convertFrozenDb(tmp, 'frozen').close();
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  JSON.stringify({ storage: { dbPath: path.join(tmp, 'frozen.sqlite'), sessionPath: path.join(tmp, 'telegram.session') } }),
);

let app: FastifyInstance;
let getDb: () => import('node:sqlite').DatabaseSync;

beforeAll(async () => {
  ({ getDb } = await import('../src/server/db.js'));
  const { buildApp } = await import('../src/server/api.js');
  app = buildApp();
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
        .all(id) as { n: number }[];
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
