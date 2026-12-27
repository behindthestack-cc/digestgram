import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline } from './fixtures/bubble.js';
import type { SelectionPreview } from '../src/shared/newSelection.js';
import type { SelectionSnapshot } from '../src/server/snapshot.js';
import { appOf } from './helpers/appOf.js';

/**
 * Answers to different questions are never mixed (#88). The fake Jev works each answer out from
 * everything the request says about the post, so an answer shows which question it belongs to. Jobs
 * are drawn at random from selections of every kind, and after each one every stored answer must be
 * the one to the question its selection says it asked.
 */

let seed = 88;
const next = () => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
  return seed / 2_147_483_648;
};
const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
const chance = (p: number) => next() < p;

const WORDS = ['harbour', 'ledger', 'timber', 'гавань', 'причал', 'تعرفه', 'orchard', 'signal', 'архив', 'glacier', 'کشتی', 'quarry'];
const postText = (n: number) => `${n} ${Array.from({ length: 9 + (n % 23) }, (_, i) => WORDS[(n * 5 + i * (n + 1)) % WORDS.length]).join(' ')}`;
const texts = (from: number, count: number) => Array.from({ length: count }, (_, i) => ({ text: postText(from + i), views: 1000 }));

interface Question {
  model: string;
  topic: string;
  excluded: string;
  kindAsked: boolean;
  channel: string;
  text: string;
}
/** The answer to a question: a number from 0 to 1 that no other question has. */
const answerTo = (q: Question) =>
  createHash('sha256').update([q.model, q.topic, q.excluded, q.kindAsked, q.channel, q.text].join('|')).digest().readUIntBE(0, 6) / 2 ** 48;
/** What a selection of an older release holds: answers to a question that nobody recorded. */
const NOBODY_KNOWS = 0.987654321;

interface Asked {
  model: string;
  state: { digest_topic: string; excluded_from_digest: string; posts: { id: string; channel: string; text: string }[] };
  questions: Record<string, unknown>;
}
const questionsOf = (r: Asked): Question[] =>
  r.state.posts.map((p) => ({
    model: r.model, topic: r.state.digest_topic, excluded: r.state.excluded_from_digest, kindAsked: `kind_${p.id}` in r.questions, channel: p.channel, text: p.text,
  }));

let asked: Asked[] = [];
let onRequest: (index: number) => void = () => {};
let refuses: (q: Question) => boolean = () => false;

let db: Pipeline['db'];
let app: FastifyInstance;
let walkSelection: string;
let collectionId: string;
/** The collection's posts as Jev reads them, by row number. */
let posts: Map<number, { channel: string; text: string }>;

beforeAll(async () => {
  fs.writeFileSync(process.env.CONFIG_PATH!, patchedConfig([['maxPostsPerRequest: 30', 'maxPostsPerRequest: 5'], ['maxConcurrency: 4', 'maxConcurrency: 2']]));
  const pipeline = await loadPipeline();
  db = pipeline.db;
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  app = appOf(registerNewSelection);
  const { setSecret } = await import('../src/server/secrets.js');
  setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ data: [] }), { status: 200 }));
  vi.mocked(pipeline.llm.decide).mockImplementation(async (opts) => {
    const request = opts as unknown as Asked;
    const index = asked.push(request) - 1;
    onRequest(index);
    const answers: Record<string, unknown> = {};
    questionsOf(request).forEach((q, i) => {
      const { id } = request.state.posts[i]!;
      const n = answerTo(q);
      answers[`rel_${id}`] = refuses(q) ? { type: 'refusal' } : { type: 'noul', noul: n };
      answers[`sig_${id}`] = { type: 'score', score: n * 3 };
      if (q.kindAsked) answers[`kind_${id}`] = { type: 'choice', choice: n < 0.2 ? 'promotion' : 'news' };
    });
    return { answers, model: request.model, usage: { inputTokens: 100, outputTokens: 0, costUsd: 0.0001 } };
  });

  setWorld({
    channels: { alpha: channel('1', 'alpha', 'Alpha'), beta: channel('2', 'beta', 'Beta') },
    similar: { alpha: [], beta: [] },
    // The same text in both channels is dropped as a repost, so each channel has texts of its own.
    posts: { alpha: [...texts(1, 14), { text: 'too short', views: 1 }], beta: texts(40, 13) },
  });
  const project = db.createProject({
    name: 'Harbours',
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'Harbour news', exclusions: [] },
    seeds: [{ tgId: '1', username: 'alpha', title: 'Alpha', participants: 1 }, { tgId: '2', username: 'beta', title: 'Beta', participants: 1 }],
    settings: { depth: 0, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
  });
  const { runId } = await pipeline.startRun(project.id);
  await waitForRun(db, runId);
  walkSelection = db.selectionOfRun(runId);
  collectionId = db.collectionOfRun(runId);
  posts = new Map(db.listPosts(walkSelection).map((p) => [p.id, { channel: p.channelTitle!, text: p.text }]));
  return () => vi.unstubAllGlobals();
}, 60_000);

beforeEach(() => {
  asked = [];
  onRequest = () => {};
  refuses = () => false;
});

type Recorded = { model: string; topic: string; excluded: string; kindAsked: boolean; cut: number } | null;

/** What a selection says it asked, read from its snapshot without the app's own functions; null when a part isn't recorded. */
function saidToAsk(snapshot: SelectionSnapshot): Recorded {
  const { criteria: c, jev: j } = snapshot;
  const parts = [c.topicStatement, c.coverage, c.filterRules, j.model, j.askKind, j.maxCharsPerPost, j.enabled, snapshot.wording] as { origin: string; recorded?: any }[];
  if (parts.some((v) => v.origin !== 'recorded')) return null;
  const [topicStatement, coverage, filterRules, model, kindAsked, cut] = parts.map((v) => v.recorded);
  return {
    model, kindAsked, cut,
    topic: coverage.length ? `${topicStatement} Covers: ${coverage.join('; ')}` : topicStatement,
    excluded: filterRules.join('; ') || 'nothing in particular',
  };
}
const cutTo = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);
const about = (postId: number, r: NonNullable<Recorded>): Question => {
  const post = posts.get(postId)!;
  return { model: r.model, topic: r.topic, excluded: r.excluded, kindAsked: r.kindAsked, channel: post.channel, text: cutTo(post.text, r.cut) };
};
const noAnswer = (reason: string | null) => reason === 'jev_error' || reason === 'jev_refusal';

const selections = () => db.getDb().prepare('SELECT id FROM selections WHERE collection_id = ?').all(collectionId).map((r) => r.id as string);

/** Checks every stored answer of the collection, and returns the questions that have one. */
function answeredQuestions(): Set<string> {
  const known = new Set<string>();
  for (const id of selections()) {
    const said = saidToAsk(db.selectionSnapshot(id)!);
    for (const row of db.selectionPostRows(id)) {
      if (!row.jev || noAnswer(row.jev.reason)) continue;
      if (!said) {
        // Only a selection that doesn't claim to know its question may hold such an answer.
        expect(row.jev.relevance).toBe(NOBODY_KNOWS);
        continue;
      }
      const question = about(row.postId, said);
      expect(row.jev.relevance, `${id}, post ${row.postId}`).toBe(answerTo(question));
      known.add(JSON.stringify(question));
    }
  }
  return known;
}

/** A finished selection that was made elsewhere: other limits, answers missing, or a question nobody recorded. */
function planted(change: (snapshot: SelectionSnapshot) => void): string {
  const snapshot = structuredClone(db.selectionSnapshot(walkSelection)!);
  change(snapshot);
  const said = saidToAsk(snapshot);
  const id = db.createSelection(collectionId, snapshot);
  const insert = db.getDb().prepare('INSERT INTO selection_posts (selection_id, post_id, prefilter, prefilter_reason, jev_json) VALUES (?, ?, ?, ?, ?)');
  for (const row of db.selectionPostRows(walkSelection)) {
    const relevance = said ? answerTo(about(row.postId, said)) : NOBODY_KNOWS;
    const answer = chance(0.15) ? null : { relevance, signal: relevance, kind: null, keep: true, reason: null };
    insert.run(id, row.postId, row.prefilter, row.prefilterReason, row.prefilter === 'keep' && answer ? JSON.stringify(answer) : null);
  }
  db.finishSelection(id);
  return id;
}
const recorded = <T>(v: T) => ({ origin: 'recorded' as const, recorded: v });

const post = async <T>(url: string, payload: object) => {
  const res = await app.inject({ method: 'POST', url, payload });
  expect(res.statusCode, res.body).toBeLessThan(300);
  return res.json() as T;
};

describe('answers to different questions', () => {
  it('are never mixed, whatever is started from what, and nothing is asked twice', { timeout: 120_000 }, async () => {
    planted((s) => Object.assign(s.jev, { maxCharsPerPost: recorded(60), maxPostsPerRequest: recorded(3) }));
    planted((s) => Object.assign(s.jev, { maxCharsPerRequest: recorded(300) }));
    planted((s) => Object.assign(s.jev, { askKind: recorded(false) }));
    planted((s) => Object.assign(s.criteria, { topicStatement: { origin: 'reconstructed', reconstructed: 'Harbour news', from: 'the project' } }));
    planted((s) => Object.assign(s.jev, { maxCharsPerPost: { origin: 'unknown' } }));
    planted((s) => Object.assign(s.criteria, { coverage: { origin: 'unknown' }, filterRules: { origin: 'unknown' } }));
    let known = answeredQuestions();
    const { cancelRun } = await import('../src/server/runs.js');

    const change = () => ({
      ...(chance(0.6)
        ? { criteria: { topicStatement: pick(['Harbour news', 'Ferries', 'Tide tables', ' Harbour news ']), ...(chance(0.5) ? { coverage: pick([[], ['Tides'], ['Tides', 'Tolls'], ['Tolls', 'Tides']]) } : {}), ...(chance(0.3) ? { filterRules: pick([[], ['Drop adverts']]) } : {}) } }
        : {}),
      ...(chance(0.2) ? { model: pick(['typesafe/jev-1.14', 'typesafe/jev-1.16']) } : {}),
      ...(chance(0.4) ? { relevanceThreshold: Math.round(next() * 100) / 100 } : {}),
      ...(chance(0.4) ? { askAgain: true } : {}),
    });
    const seen = { asked: 0, reused: 0, cancelled: 0, failed: 0, two: 0 };

    for (let round = 0; round < 70; round++) {
      asked = [];
      const from = pick(selections());
      const body = change();
      const before = (await post<{ preview: SelectionPreview }>(`/api/selections/${from}/preview`, body)).preview;
      const trouble = pick(['none', 'none', 'none', 'a batch', 'refusals', 'cancel', 'two jobs']);
      let runId = '';
      onRequest = (i) => {
        if (trouble === 'cancel' && i === 1) cancelRun(runId);
        if (trouble === 'a batch' && i === 1) throw new Error('no luck');
      };
      refuses = (q) => trouble === 'refusals' && q.text.length % 5 === 0;
      const started = await post<{ runId: string; selectionId: string }>(`/api/selections/${from}/selections`, body);
      runId = started.runId;
      const beside = trouble === 'two jobs' ? await post<{ runId: string }>(`/api/selections/${pick(selections().filter((id) => db.selectionStatus(id) !== 'being_made'))}/selections`, change()) : null;
      const run = await waitForRun(db, runId);
      if (beside) await waitForRun(db, beside.runId);

      const sent = asked.flatMap(questionsOf).map((q) => JSON.stringify(q));
      expect(sent.filter((q) => known.has(q))).toEqual([]);
      if (!beside) {
        expect(new Set(sent).size).toBe(sent.length);
        if (run.status !== 'cancelled') {
          expect(asked).toHaveLength(before.ask?.requests ?? 0);
          expect(sent).toHaveLength(before.ask?.posts ?? 0);
        }
      }
      known = answeredQuestions();
      seen.asked += sent.length;
      seen.reused += run.stats.estimate?.reused ?? 0;
      if (run.status === 'cancelled') seen.cancelled++;
      if (trouble === 'a batch' && asked.length > 1) seen.failed++;
      if (beside) seen.two++;
    }
    // The draw did reach each of the cases it is there for.
    for (const [what, times] of Object.entries(seen)) expect(times, what).toBeGreaterThan(2);
  });
});
