import crypto from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { commentsApp } from './helpers/commentsApp.js';
import { seedSelection, type SeedPost } from './helpers/commentedSelection.js';
import { fakeGateway } from './helpers/fakeGateway.js';
import type { CommentSpec } from './helpers/fake-comments-telegram.js';
import type { AnalysisView } from '../src/shared/questions.js';

/** A question that reads only the posts whose comments were fetched (#125), over the HTTP API with a fake model. */

interface SentPost {
  post: number;
  text: string;
  comments?: { comment: number; context?: true; text: string }[];
}
interface Call {
  user: string;
  system: string;
  posts?: SentPost[];
}

const models = vi.hoisted(() => ({ calls: [] as unknown[], broken: null as string | null }));

vi.mock('../src/server/llm.js', async (original) => ({
  ...(await original<object>()),
  listModels: vi.fn(async () => ({ chat: [], decisions: [] })),
  chat: vi.fn(async (request: { model: string; system: string; user: string }) => {
    const body = JSON.parse(request.user.split('\n\nYour previous')[0]!) as { posts?: SentPost[]; sets?: { set: number }[] };
    const call = { ...request, posts: Array.isArray(body.posts) ? body.posts : undefined };
    models.calls.push(call);
    const of = { model: request.model, usage: { inputTokens: 100, outputTokens: 50, costUsd: 0.001 } };
    if (call.posts) {
      if (models.broken && call.posts.some((p) => p.text.includes(models.broken!))) return { ...of, text: 'no' };
      // Only a post marked CITE is noted, so that an earlier result cites some of them.
      const findings = call.posts.flatMap((p) => (p.text.includes('CITE') ? [{ post: p.post, quote: p.text, translation: 'P', values: {} }] : []));
      return { ...of, text: JSON.stringify({ findings }) };
    }
    const answer = body.sets
      ? { sets: body.sets.map((s) => ({ set: s.set, same: [] })) }
      : request.system.includes('"groups"')
        ? { groups: [] }
        : { sections: [{ title: '', statements: [{ text: 'A.', findings: Array.from({ length: 30 }, (_, i) => i + 1) }] }] };
    return { ...of, text: JSON.stringify(answer) };
  }),
}));

let t: Awaited<ReturnType<typeof commentsApp>>;
beforeAll(async () => {
  t = await commentsApp({ llm: { maxConcurrency: 1 } });
  fakeGateway().install();
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
});
beforeEach(() => {
  models.calls.length = 0;
  models.broken = null;
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await t.close();
});

const readerCalls = () => (models.calls as Call[]).filter((c) => c.posts);
const sentTexts = () => [...new Set(readerCalls().flatMap((c) => c.posts!.map((p) => p.text)))].sort();
const db = async () => (await import('../src/server/db.js')).getDb();

interface Kind {
  /** Comments with words, and ones without (a sticker). */
  words: number;
  wordless?: number;
  cite?: boolean;
  kept?: boolean;
}

let next = 0;
async function selection(kinds: Kind[]) {
  const n = ++next;
  const posts = kinds.map((k, i): SeedPost => {
    const comments: CommentSpec[] = [
      ...Array.from({ length: k.words }, (_, c) => ({ text: `Comment ${c} under post ${i + 1} of ${n}.` })),
      ...Array.from({ length: k.wordless ?? 0 }, () => ({ text: '' })),
    ];
    return {
      msgId: i + 1,
      comments: comments.length || 'none',
      ...(comments.length > 0 ? { thread: { comments, size: comments.length } } : {}),
      text: `Post ${i + 1} of ${n}${k.cite ? ' CITE' : ''} says the pier is closed.`,
      ...(k.kept === false ? { kept: false } : {}),
    };
  });
  const made = await seedSelection(t.fake, [{ username: `tern${n}`, tgId: `${2000 + n}`, posts }]);
  const { setId } = await t.fetchComments(made.selectionId, { perPost: 1000, total: 5000 });
  return { ...made, setId, n };
}

/** The texts of the kept posts with a chosen comment with words, counted from the stored rows. */
async function textsWithComments(setId: string): Promise<string[]> {
  const rows = (await db())
    .prepare(
      `SELECT DISTINCT p.text FROM comments c JOIN collection_posts p ON p.id = c.post_id
       JOIN selection_posts s ON s.post_id = p.id AND s.selection_id = (SELECT selection_id FROM comment_sets WHERE id = c.set_id)
       WHERE c.set_id = ? AND c.context = 0 AND trim(c.text) <> '' AND json_extract(s.jev_json, '$.keep') = 1`,
    )
    .all(setId) as { text: string }[];
  return rows.map((r) => r.text).sort();
}

const ask = async (selectionId: string, more: object = {}) => {
  const { status, body } = await t.json('POST', `/api/selections/${selectionId}/analyses`, { question: 'What about the pier?', ...more });
  expect(status, JSON.stringify(body)).toBe(202);
  return { run: await t.ended(body.runId), id: body.analysisId as string };
};
const view = async (id: string): Promise<AnalysisView> => (await t.json('GET', `/api/analyses/${id}`)).body.analysis;
const snapshotOf = async (id: string) =>
  JSON.parse(((await db()).prepare('SELECT snapshot FROM analyses WHERE id = ?').get(id) as { snapshot: string }).snapshot);
const estimate = async (selectionId: string, more: object) =>
  (await t.json('POST', `/api/selections/${selectionId}/question-estimate`, { question: 'What about the pier?', columns: [], draw: 1, ...more })).body.estimate;

/** A small generator, the same on every run. */
function random(seed: number) {
  let s = seed;
  return (n: number) => (s = (s * 48271) % 2147483647) % n;
}

describe('a question of only the posts with the comments', () => {
  it('sends, without the checkbox, the same requests and keeps the same snapshot as before', async () => {
    const made = await selection([{ words: 3, cite: true }, { words: 0 }, { words: 2 }]);
    const { id } = await ask(made.selectionId, { comments: { set: made.setId } });
    const snapshot = await snapshotOf(id);
    const plain = (text: string) => text.replaceAll(made.setId, 'SET').replaceAll(`of ${made.n}`, 'of N').replaceAll(`tern${made.n}`, 'tern');
    const sha = (text: string) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
    expect(sha(plain(JSON.stringify((models.calls as Call[]).map((c) => [c.system, c.user]))))).toBe('2f09501598cd7f5c');
    expect(sha(plain(JSON.stringify({ ...snapshot, comments: { ...snapshot.comments, fetchedAt: '' } })))).toBe('18a88534f6f89d77');
  });

  it('asks exactly the posts a count of the stored rows gives, for generated selections', async () => {
    const roll = random(125);
    for (let seed = 0; seed < 6; seed++) {
      const kinds: Kind[] = Array.from({ length: 3 + roll(5) }, () => ({
        words: roll(2) * roll(4),
        wordless: roll(3) === 0 ? 1 : 0,
        cite: roll(2) === 0,
        kept: roll(5) !== 0,
      }));
      kinds[0] = { words: 2, cite: true };
      kinds[1] = { words: 0, wordless: 1, cite: true };
      const made = await selection(kinds);
      const commented = await textsWithComments(made.setId);
      const kept = kinds.filter((k) => k.kept !== false).length;
      const comments = { set: made.setId, onlyPosts: true };

      // The estimate says both numbers, with and without the checkbox, and costs the posts it would read.
      for (const c of [{ set: made.setId }, comments]) {
        const said = await estimate(made.selectionId, { comments: c });
        expect(said.commented).toEqual({ posts: commented.length, of: kept });
        expect(said.posts).toBe('onlyPosts' in c ? commented.length : kept);
      }

      models.calls.length = 0;
      const without = await ask(made.selectionId, { comments: { set: made.setId } });
      expect(sentTexts()).toHaveLength(kept);
      models.calls.length = 0;
      const { run, id } = await ask(made.selectionId, { comments });
      expect(run.status, run.error).toBe('done');
      expect(sentTexts()).toEqual(commented);
      expect(run.stats.reading).toMatchObject({ posts: commented.length, postsRead: commented.length });
      expect(await view(id)).toMatchObject({ posts: commented.length, postsRead: commented.length });
      expect((await view(id)).comments!.onlyOf).toBe(commented.length < kept ? kept : undefined);
      expect((await view(without.id)).comments!.onlyOf).toBeUndefined();

      // With only the cited posts too: those in both.
      const only = { kind: 'analysis', id: without.id };
      const citedAndCommented = commented.filter((text) => text.includes('CITE'));
      const cited = kinds.filter((k) => k.cite && k.kept !== false).length;
      models.calls.length = 0;
      const both = await ask(made.selectionId, { comments, only });
      expect(sentTexts()).toEqual(citedAndCommented);
      expect((await view(both.id)).comments!.onlyOf).toBe(citedAndCommented.length < cited ? cited : undefined);
      expect((await estimate(made.selectionId, { comments, only })).commented).toEqual({ posts: citedAndCommented.length, of: cited });

      // A trial draws from the same posts.
      models.calls.length = 0;
      const tried = await t.json('POST', `/api/selections/${made.selectionId}/trials`, { question: 'What about the pier?', draw: 1, comments });
      await t.ended(tried.body.runId);
      expect(sentTexts()).toEqual(commented);
      expect((await t.json('GET', `/api/trials/${tried.body.trialId}`)).body.trial).toMatchObject({ posts: commented.length, selectionPosts: commented.length });
    }
  }, 120_000);

  it('reads the missing ones of the same posts after a part failed, and keeps them in the snapshot', async () => {
    const made = await selection([{ words: 2 }, { words: 0 }, { words: 2 }, { words: 0 }]);
    models.broken = `Post 1 of ${made.n}`;
    const { id } = await ask(made.selectionId, { comments: { set: made.setId, onlyPosts: true }, partChars: 1 });
    expect(await view(id)).toMatchObject({ status: 'incomplete', posts: 2, postsRead: 1 });
    expect((await snapshotOf(id)).comments.only).toEqual({ posts: expect.arrayContaining([made.postId(`tern${made.n}/1`), made.postId(`tern${made.n}/3`)]), of: 4 });
    models.broken = null;
    models.calls.length = 0;
    const { body } = await t.json('POST', `/api/analyses/${id}/missing-parts`);
    expect((await t.ended(body.runId)).status).toBe('done');
    expect(sentTexts()).toEqual([`Post 1 of ${made.n} says the pier is closed.`]);
    expect(await view(id)).toMatchObject({ status: 'finished', posts: 2, postsRead: 2, comments: { onlyOf: 4 } });
    const { body: list } = await t.json('GET', `/api/selections/${made.selectionId}/analyses`);
    expect(list.analyses[0]).toMatchObject({ posts: 2, onlyCommented: 4 });
  });

  it('tells the writer that only these were read, and builds the requests again from the snapshot', async () => {
    const made = await selection([{ words: 2, cite: true }, { words: 0 }]);
    const { id } = await ask(made.selectionId, { comments: { set: made.setId, onlyPosts: true } });
    const sent = (models.calls as Call[]).filter((c) => !c.posts);
    expect(JSON.parse(sent.at(-1)!.user).posts).toEqual({ read: 1, withFindings: 1, of: 2 });
    expect(sent.at(-1)!.system).toContain('Only the posts whose comments were fetched were read');
    const { rebuildReconcilerRequests, rebuildRequests } = await import('../src/server/questions/rebuild.js');
    expect(rebuildReconcilerRequests(id).at(-1)!.system).toBe(sent.at(-1)!.system);
    expect(rebuildReconcilerRequests(id).at(-1)!.user).toBe(sent.at(-1)!.user);
    // The estimate counts the same words.
    const { expectedRequests } = await import('../src/server/questions/estimate.js');
    const { evidenceOf } = await import('../src/server/db/questions.js');
    expect(expectedRequests(await snapshotOf(id), evidenceOf(id), 1).at(-1)!.system).toBe(sent.at(-1)!.system);
    expect(rebuildRequests(id).map((r) => r.user)).toEqual(readerCalls().map((c) => c.user));

    // Asked again, the choice is taken along.
    const from = (await t.json('GET', `/api/selections/${made.selectionId}/question-form?from=${id}`)).body.form.from;
    expect(from).toMatchObject({ commentSet: made.setId, onlyCommented: true });
    const fromOf = async (analysisId: string) => (await t.json('GET', `/api/selections/${made.selectionId}/question-form?from=${analysisId}`)).body.form.from;
    const all = await ask(made.selectionId, { comments: { set: made.setId } });
    expect((await fromOf(all.id)).onlyCommented).toBe(false);
    // Where all posts asked had some comments, nobody had a choice.
    const cited = await ask(made.selectionId, { comments: { set: made.setId, onlyPosts: true }, only: { kind: 'analysis', id } });
    expect(await fromOf(cited.id)).toMatchObject({ commentSet: made.setId });
    expect(await fromOf(cited.id)).not.toHaveProperty('onlyCommented');
  });

  it('refuses, before the start, when the cited posts have no comments', async () => {
    const made = await selection([{ words: 2 }, { words: 0, cite: true }]);
    const { id } = await ask(made.selectionId);
    const only = { kind: 'analysis', id };
    const comments = { set: made.setId, onlyPosts: true };
    expect((await estimate(made.selectionId, { comments, only })).commented).toEqual({ posts: 0, of: 1 });
    models.calls.length = 0;
    for (const route of ['analyses', 'trials']) {
      const { status, body } = await t.json('POST', `/api/selections/${made.selectionId}/${route}`, { question: 'q', comments, only, ...(route === 'trials' ? { draw: 1 } : {}) });
      expect(status).toBe(400);
      expect(body.error).toContain('has comments in this set, so there is nothing to read');
    }
    expect(models.calls).toHaveLength(0);
  });
});
