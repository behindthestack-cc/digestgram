import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { commentsApp } from '../helpers/commentsApp.js';
import { answerPlaces, seedSelection, type SeedPost } from '../helpers/commentedSelection.js';
import { fakeGateway } from '../helpers/fakeGateway.js';
import type { CommentSpec } from '../helpers/fake-comments-telegram.js';
import type { AnalysisView } from '../../src/shared/questions.js';
import { appOf, noCheck } from '../helpers/appOf.js';

/**
 * Which posts a question reads, over the HTTP API with a fake model: the price, the start, the page, a
 * trial, the missing parts and the rebuilt requests are of the posts a count of the stored rows gives,
 * in its order. All posts, only the cited ones (#113), only those with comments (#125), and both.
 * Origins and taken-over posts are in postsRead.refresh.oracle.test.ts.
 */

interface SentPost {
  text: string;
}

const models = vi.hoisted(() => ({ sent: [] as string[][], reads: null as ((texts: string[]) => boolean) | null }));

vi.mock('../../src/server/llm.js', async (original) => ({
  ...(await original<object>()),
  listModels: vi.fn(async () => ({ chat: [], decisions: [] })),
  chat: vi.fn(async (request: { model: string; system: string; user: string }) => {
    const body = JSON.parse(request.user.split('\n\nYour previous')[0]!) as { posts?: (SentPost & { post: number })[]; sets?: { set: number }[] };
    const of = { model: request.model, usage: { inputTokens: 100, outputTokens: 50, costUsd: 0.001 } };
    if (Array.isArray(body.posts)) {
      const texts = body.posts.map((p) => p.text);
      models.sent.push(texts);
      if (models.reads && !models.reads(texts)) return { ...of, text: 'no' };
      // Only a post marked CITE is noted, so that an earlier result cites some of them.
      const findings = body.posts.flatMap((p) => (p.text.includes('CITE') ? [{ post: p.post, quote: p.text, translation: 'P', values: {} }] : []));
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
  t = await commentsApp(async () => {
    const { registerRuns } = await import('../../src/server/api/runs.js');
    const { registerQuestions } = await import('../../src/server/questions/routes.js');
    const { registerMissingParts } = await import('../../src/server/questions/missingRoutes.js');
    const { registerQuestionForm } = await import('../../src/server/questions/formRoutes.js');
    const { registerTrials } = await import('../../src/server/questions/trialRoutes.js');
    const { registerComments } = await import('../../src/server/comments/routes.js');
    return appOf(registerRuns, registerQuestions(noCheck), registerMissingParts, registerQuestionForm, registerTrials, registerComments);
  }, { llm: { maxConcurrency: 1 } });
  fakeGateway().install();
  (await import('../../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
});
beforeEach(() => {
  models.sent.length = 0;
  models.reads = null;
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await t.close();
});

const db = async () => (await import('../../src/server/db.js')).getDb();
/** The texts of the posts in the order they were first sent; a post with comments can be sent in several entries. */
const inOrder = (requests: string[][]) => [...new Set(requests.flat())];
const sentSince = () => inOrder(models.sent.splice(0));

interface Kind {
  /** Comments with words, and ones without (a sticker). */
  words: number;
  wordless?: number;
  /** One more with words that isn't chosen: it is there because a chosen one without words answers it. */
  answered?: boolean;
  cite?: boolean;
  kept?: boolean;
}

/** In every selection. Each narrowing keeps some and leaves out some, and each another number: of 6 kept posts, 4 are cited, 3 have comments, 2 both. */
const EACH: Kind[] = [
  { words: 2, cite: true },
  { words: 0, answered: true, cite: true },
  { words: 1, cite: true },
  { words: 0, wordless: 1, cite: true },
  { words: 1 },
  { words: 0 },
  { words: 2, cite: true, kept: false },
];

let next = 0;
/** Posts of two channels whose times interleave, stored the other way round: the readers' order is neither that of the times nor that of the rows. */
async function selection(kinds: Kind[]) {
  const n = ++next;
  const posts = kinds.map((k, i): SeedPost => {
    const comments: CommentSpec[] = [
      ...Array.from({ length: k.words }, (_, c) => ({ text: `Comment ${c} under post ${i + 1} of ${n}.` })),
      ...Array.from({ length: k.wordless ?? 0 }, () => ({ text: '' })),
      // Two of each post are chosen, those with the most reactions.
      ...(k.answered ? [{ text: `Comment under post ${i + 1} of ${n}.` }, { text: '', reactions: [9] }, { text: '', reactions: [9] }] : []),
    ];
    return {
      msgId: i + 1,
      comments: comments.length || 'none',
      ...(comments.length > 0 ? { thread: { comments, size: comments.length } } : {}),
      text: `Post ${i + 1} of ${n}${k.cite ? ' CITE' : ''} says the pier is closed.`,
      ...(k.kept === false ? { kept: false } : {}),
    };
  });
  const channels = [
    { username: `tern${n}`, tgId: `${2000 + n}`, posts: posts.filter((_, i) => i % 2 === 0) },
    { username: `heron${n}`, tgId: `${3000 + n}`, posts: posts.filter((_, i) => i % 2 === 1) },
  ];
  const made = await seedSelection(t.fake, channels.map((c) => ({ ...c, posts: c.posts.toReversed() })).toReversed());
  for (const { username, posts: own } of channels) {
    for (const p of own) if (kinds[p.msgId - 1]!.answered) answerPlaces(t.fake, username, p.msgId, p.thread!.comments!, [[2, 0]]);
  }
  const { setId, set } = await t.fetchComments(made.selectionId, { choose: 'most', perPost: 2, total: 5000 });
  // A post whose comments couldn't be read would pass for one without any.
  expect(set.posts.map((p: { state: string }) => p.state)).not.toContain('error');
  return { ...made, setId };
}

/** The texts of the posts the selection kept, by channel and date as readers get them, narrowed to those with a chosen comment with words, and to the marked ones. */
async function stored(selectionId: string, { commentedIn, cited }: { commentedIn?: string; cited?: boolean } = {}): Promise<string[]> {
  const rows = (await db())
    .prepare(
      `SELECT p.text FROM selections s JOIN collection_posts p ON p.collection_id = s.collection_id
       JOIN selection_posts v ON v.selection_id = s.id AND v.post_id = p.id
       WHERE s.id = ? AND v.prefilter = 'keep' AND json_extract(v.jev_json, '$.keep') = 1
       AND (? IS NULL OR EXISTS (SELECT 1 FROM comments c WHERE c.set_id = ? AND c.post_id = p.id AND c.context = 0 AND trim(c.text) <> ''))
       AND (? = 0 OR instr(p.text, 'CITE') > 0)
       ORDER BY p.channel_tg_id, p.date, p.msg_id`,
    )
    .all(selectionId, commentedIn ?? null, commentedIn ?? null, cited ? 1 : 0) as { text: string }[];
  return rows.map((r) => r.text);
}

const QUESTION = 'What about the pier?';
const view = async (id: string): Promise<AnalysisView> => (await t.json('GET', `/api/analyses/${id}`)).body.analysis;
const estimate = async (selectionId: string, more: object) =>
  (await t.json('POST', `/api/selections/${selectionId}/question-estimate`, { question: QUESTION, columns: [], draw: 1, ...more })).body.estimate;

const ask = async (selectionId: string, more: object = {}) => {
  const { status, body } = await t.json('POST', `/api/selections/${selectionId}/analyses`, { question: QUESTION, ...more });
  expect(status, JSON.stringify(body)).toBe(202);
  return { run: await t.ended(body.runId), id: body.analysisId as string };
};

/** Every way to the posts of one question gives `expected`. Returns the analysis. */
async function readsExactly(selectionId: string, more: object, expected: string[]) {
  expect(expected.length).toBeGreaterThan(1);
  // The price.
  expect((await estimate(selectionId, more)).posts).toBe(expected.length);

  // The start: every post a part of its own, and only the second one answered.
  models.sent.length = 0;
  models.reads = (texts) => texts.includes(expected[1]!);
  const { id } = await ask(selectionId, { ...more, partChars: 1 });
  expect(sentSince()).toEqual(expected);
  // The page.
  expect(await view(id)).toMatchObject({ status: 'incomplete', posts: expected.length, postsRead: 1 });

  // The missing parts.
  models.reads = null;
  const { body } = await t.json('POST', `/api/analyses/${id}/missing-parts`);
  expect((await t.ended(body.runId)).status, JSON.stringify(body)).toBe('done');
  expect(sentSince()).toEqual(expected.filter((_, i) => i !== 1));
  expect(await view(id)).toMatchObject({ status: 'finished', posts: expected.length, postsRead: expected.length });

  // The rebuilt requests.
  const { rebuildRequests } = await import('../../src/server/questions/rebuild.js');
  expect(inOrder(rebuildRequests(id).map((r) => (JSON.parse(r.user) as { posts: SentPost[] }).posts.map((p) => p.text)))).toEqual(expected);

  // A trial draws from the same posts; up to 20 it takes all, in their order.
  const tried = await t.json('POST', `/api/selections/${selectionId}/trials`, { question: QUESTION, draw: 1, ...more });
  await t.ended(tried.body.runId);
  expect(sentSince()).toEqual(expected);
  expect((await t.json('GET', `/api/trials/${tried.body.trialId}`)).body.trial).toMatchObject({ posts: expected.length, selectionPosts: expected.length });
  return id;
}

/** A small generator, the same on every run. */
function random(seed: number) {
  let s = seed;
  return (n: number) => (s = (s * 48271) % 2147483647) % n;
}

describe('the posts a question reads', () => {
  it('asks exactly the posts a count of the stored rows gives, for generated selections', async () => {
    const roll = random(125);
    for (let seed = 0; seed < 6; seed++) {
      const more: Kind[] = Array.from({ length: roll(4) }, () => ({
        words: roll(2) * roll(4),
        wordless: roll(3) === 0 ? 1 : 0,
        cite: roll(2) === 0,
        kept: roll(5) !== 0,
      }));
      const made = await selection([...EACH, ...more]);
      const all = await stored(made.selectionId);
      const commented = await stored(made.selectionId, { commentedIn: made.setId });
      const cited = await stored(made.selectionId, { cited: true });
      const citedAndCommented = await stored(made.selectionId, { commentedIn: made.setId, cited: true });
      const comments = { set: made.setId, onlyPosts: true };

      // The estimate says both numbers, with and without the checkbox.
      for (const c of [{ set: made.setId }, comments]) {
        expect((await estimate(made.selectionId, { comments: c })).commented).toEqual({ posts: commented.length, of: all.length });
      }

      // No narrowing.
      const unnarrowed = await readsExactly(made.selectionId, {}, all);
      const without = await readsExactly(made.selectionId, { comments: { set: made.setId } }, all);
      expect((await view(without)).comments!.onlyOf).toBeUndefined();

      // Only those with comments.
      const id = await readsExactly(made.selectionId, { comments }, commented);
      expect((await view(id)).comments!.onlyOf).toBe(commented.length < all.length ? all.length : undefined);
      const { run } = await ask(made.selectionId, { comments });
      expect(run.status, run.error).toBe('done');
      expect(run.stats.reading).toMatchObject({ posts: commented.length, postsRead: commented.length });

      // Only the cited posts.
      const only = { kind: 'analysis', id: unnarrowed };
      await readsExactly(made.selectionId, { only }, cited);

      // Both: those in both.
      const both = await readsExactly(made.selectionId, { comments, only }, citedAndCommented);
      expect((await view(both)).comments!.onlyOf).toBe(citedAndCommented.length < cited.length ? cited.length : undefined);
      expect((await estimate(made.selectionId, { comments, only })).commented).toEqual({ posts: citedAndCommented.length, of: cited.length });
    }
  }, 120_000);
});
