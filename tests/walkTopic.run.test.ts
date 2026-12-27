import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline } from './fixtures/bubble.js';
import type { SelectionSnapshot } from '../src/server/snapshot.js';
import type { Deletion } from '../src/shared/deletion.js';
import type { Comparison } from '../src/shared/compare.js';
import type { WalkTopic } from '../src/shared/walkTopic.js';
import { appOf } from './helpers/appOf.js';

/**
 * A run of a project with a walk topic of its own (#92). The fake Jev answers by what it is asked:
 * a post is relevant when it holds the first word of the topic, so an answer shows which question it
 * belongs to.
 */

const WALK: WalkTopic = { topicStatement: 'harbour life', coverage: ['ports'] };
const CRITERIA = 'tariff decisions';
const RULE = 'Drop posts that are jokes';
const WALK_DIGEST_TOPIC = 'harbour life Covers: ports';

// Different enough from each other that the prefilter takes none for a repost.
const filler = (n: number) =>
  createHash('sha256').update(String(n)).digest('hex').match(/.{4}/g)!.slice(0, 14).map((h) => `w${h}`).join(' ');
const postOf = (words: string, n: number) => ({ text: `${words} ${filler(n)} ${n}`, views: 1000 });
const posts = (words: string, from: number, count: number) => Array.from({ length: count }, (_, i) => postOf(words, from + i));

/** Alpha is about harbours with few tariffs; its similar channel is reached only if harbours count. */
const world = {
  channels: { alpha: channel('1', 'alpha', 'Alpha'), beta: channel('2', 'beta', 'Beta') },
  similar: { alpha: ['beta'], beta: [] },
  posts: { alpha: [...posts('harbour', 1, 5), ...posts('orchard', 10, 2)], beta: [...posts('harbour tariff', 20, 3), ...posts('tariff', 30, 2)] },
};

interface Asked {
  model: string;
  state: { digest_topic: string; excluded_from_digest: string; posts: { id: string; channel: string; text: string }[] };
}
const relevant = (digestTopic: string, text: string) => new RegExp(`(^| )${digestTopic.split(' ')[0]}`).test(text);

let asked: Asked[] = [];
let failWhen: (req: Asked) => boolean = () => false;
let onRequest: (req: Asked) => unknown = () => {};

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let app: FastifyInstance;

beforeAll(async () => {
  fs.writeFileSync(
    process.env.CONFIG_PATH!,
    patchedConfig([
      ['maxPostsPerRequest: 30', 'maxPostsPerRequest: 4'],
      // Told apart from the walk's thresholds.
      ['# selection:\n#   relevanceThreshold: 0.30', 'selection:\n  relevanceThreshold: 0.5'],
    ]),
  );
  ({ db, llm, startRun } = await loadPipeline());
  const { registerRuns } = await import('../src/server/api/runs.js');
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  const { registerCollections } = await import('../src/server/api/collections.js');
  const { registerSelections } = await import('../src/server/selections/routes.js');
  const { registerCompare } = await import('../src/server/selections/compareRoutes.js');
  const { registerDeletion } = await import('../src/server/api/deletion.js');
  app = appOf(registerRuns, registerNewSelection, registerCollections, registerSelections, registerCompare, registerDeletion);
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ data: [{ id: 'typesafe/jev-1.14', name: 'Jev', pricing: { prompt: '0.0000001', completion: '0' } }] }), { status: 200 }));
  vi.mocked(llm.decide).mockImplementation(async (opts) => {
    const req = opts as unknown as Asked;
    asked.push(req);
    await onRequest(req);
    if (failWhen(req)) throw new Error('invented failure');
    const answers: Record<string, unknown> = {};
    for (const p of req.state.posts) {
      answers[`rel_${p.id}`] = { type: 'noul', noul: relevant(req.state.digest_topic, p.text) ? 0.9 : 0.1 };
      answers[`sig_${p.id}`] = { type: 'score', score: 2.4 };
      answers[`kind_${p.id}`] = { type: 'choice', choice: 'news' };
    }
    return { answers, model: req.model, usage: { inputTokens: 100, outputTokens: 0, costUsd: 0.0001 } };
  });
});

beforeEach(() => {
  asked = [];
  failWhen = () => false;
  onRequest = () => {};
  setWorld(world);
});

function project(walkTopic?: WalkTopic, filterRules: string[] = [RULE]) {
  return db.createProject({
    name: 'Harbours',
    brief: { description: 'd', answers: [], keywords: [], topicStatement: CRITERIA, coverage: [], filterRules },
    seeds: [{ tgId: '1', username: 'alpha', title: 'Alpha', participants: 1 }],
    settings: { depth: 1, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
    walkTopic,
  });
}

async function run(walkTopic?: WalkTopic, filterRules?: string[]) {
  const { runId } = await startRun(project(walkTopic, filterRules).id);
  const done = await waitForRun(db, runId);
  return { runId, run: done, collectionId: done.collectionId!, selectionId: done.selectionId! };
}

const get = async <T>(url: string) => (await app.inject({ method: 'GET', url })).json() as T;

const sentTo = (topic: string) => asked.filter((r) => r.state.digest_topic === topic);
const postsSent = (requests: Asked[]) => requests.flatMap((r) => r.state.posts.map((p) => `${p.channel}|${p.text}`));

type Selection = { id: string; status: string; stages: { kept: number; withoutAnswer: number } };
const selectionsOf = async (collectionId: string) =>
  (await get<{ collection: { status: string; selections: Selection[] } }>(`/api/collections/${collectionId}`)).collection;

/** Every stored answer is the one to the question that its selection says it asked. */
async function expectAnswersOfTheirOwnQuestion(collectionId: string) {
  for (const { id } of (await selectionsOf(collectionId)).selections) {
    const { criteria } = db.selectionSnapshot(id)!;
    const topic = (criteria.topicStatement as { recorded: string }).recorded;
    for (const p of db.listPosts(id)) {
      if (p.jev && p.jev.reason !== 'jev_error') expect([id, p.text, p.jev.relevance]).toEqual([id, p.text, relevant(topic, p.text) ? 0.9 : 0.1]);
    }
  }
}

describe('a run with a walk topic of its own that doesn’t get through', () => {
  const secondQuestion = (r: Asked) => r.state.digest_topic === CRITERIA;
  const cancelRunning = () => app.inject({ method: 'POST', url: `/api/runs/${db.listRuns().find((r) => r.status === 'running')!.id}/cancel` });

  it('is cancelled during the second question, pointing at the selection with the criteria, which is incomplete', async () => {
    onRequest = (r) => {
      if (secondQuestion(r)) return cancelRunning();
    };
    const { run: done, collectionId, selectionId } = await run(WALK);
    expect(done.status).toBe('cancelled');
    const collection = await selectionsOf(collectionId);
    expect(collection.status).toBe('finished');
    const [walk, criteria] = collection.selections;
    expect(criteria!.id).toBe(selectionId);
    expect([walk!.status, criteria!.status]).toEqual(['finished', 'incomplete']);
    expect(done.stats.walkTopic?.asked?.kept).toBe(8);
    expect(done.stats.funnel.postsAfterJev).toBe(criteria!.stages.kept);
    expect(done.digestId).toBeNull();
    await expectAnswersOfTheirOwnQuestion(collectionId);
  });

  it('fails when no request of the second question is answered, and “Ask again” asks only for that one', async () => {
    failWhen = secondQuestion;
    const { run: done, collectionId, selectionId } = await run(WALK);
    expect(done.status).toBe('failed');
    expect(done.error).toMatch(/Ask again/);
    const [walk, criteria] = (await selectionsOf(collectionId)).selections;
    expect([walk!.status, criteria!.status, criteria!.id]).toEqual(['finished', 'incomplete', selectionId]);
    expect(criteria!.stages.withoutAnswer).toBe(12);

    failWhen = () => false;
    asked = [];
    const again = await app.inject({ method: 'POST', url: `/api/selections/${selectionId}/selections`, payload: { askAgain: true } });
    expect(again.statusCode).toBe(202);
    await waitForRun(db, (again.json() as { runId: string }).runId);
    expect(new Set(asked.map((r) => r.state.digest_topic))).toEqual(new Set([CRITERIA]));
    expect(postsSent(asked)).toHaveLength(12);
    await expectAnswersOfTheirOwnQuestion(collectionId);
  });

  it('writes the digest when one batch of the second question fails, and says which selection is incomplete', async () => {
    let failed = false;
    failWhen = (r) => secondQuestion(r) && !failed && (failed = true);
    const { run: done, collectionId } = await run(WALK);
    expect(done.status).toBe('done');
    const [walk, criteria] = (await selectionsOf(collectionId)).selections;
    expect([walk!.status, criteria!.status]).toEqual(['finished', 'incomplete']);
    expect(criteria!.stages.withoutAnswer).toBeGreaterThan(0);
    await expectAnswersOfTheirOwnQuestion(collectionId);
  });

  it('counts what the criteria keep batch by batch, so that the count stands when the server stops in between', async () => {
    const { failInterruptedRuns } = await import('../src/server/atStart.js');
    let requests = 0;
    onRequest = async (r) => {
      if (!secondQuestion(r) || ++requests !== 3) return;
      // The other two batches are answered and stored by then.
      await new Promise((done) => setTimeout(done, 200));
      failInterruptedRuns();
    };
    const { run: stopped, collectionId, selectionId } = await run(WALK);
    expect(stopped.status).toBe('failed');
    expect(stopped.digestId).toBeNull();
    const [walk, criteria] = (await selectionsOf(collectionId)).selections;
    expect([walk!.status, criteria!.status, criteria!.id]).toEqual(['finished', 'incomplete', selectionId]);
    expect(criteria!.stages.kept).toBeGreaterThan(0);
    expect(stopped.stats.funnel.postsAfterJev).toBe(criteria!.stages.kept);
    expect(stopped.stats.walkTopic?.asked?.kept).toBe(8);
    // The job goes on in this process, where a stopped server would not; let it end before the next test.
    await new Promise((done) => setTimeout(done, 300));
  });

  it('makes no selection with the criteria when it is cancelled during the walk', async () => {
    onRequest = cancelRunning;
    const { run: done, collectionId, selectionId } = await run(WALK);
    expect(done.status).toBe('cancelled');
    const collection = await selectionsOf(collectionId);
    expect(collection.status).toBe('incomplete');
    expect(collection.selections.map((s) => [s.id, s.status])).toEqual([[selectionId, 'incomplete']]);
    expect(done.stats.walkTopic).toEqual({ selectionId });
    expect(asked.some(secondQuestion)).toBe(false);
  });
});

describe('a run with a walk topic of its own', () => {
  it('asks the walk topic without filter rules during the walk, then the criteria about the same posts', async () => {
    const { run: done } = await run(WALK);
    expect(done.status).toBe('done');
    const walk = sentTo(WALK_DIGEST_TOPIC);
    const second = sentTo(CRITERIA);
    expect(walk.length + second.length).toBe(asked.length);
    expect(asked.indexOf(second[0]!)).toBeGreaterThan(asked.indexOf(walk.at(-1)!));
    expect(new Set(walk.map((r) => r.state.excluded_from_digest))).toEqual(new Set(['nothing in particular']));
    expect(new Set(second.map((r) => r.state.excluded_from_digest))).toEqual(new Set([RULE]));
    expect(postsSent(walk)).toHaveLength(12);
    expect(new Set(postsSent(walk)).size).toBe(12);
    expect([...postsSent(second)].sort()).toEqual([...postsSent(walk)].sort());
  });

  it('lets only the walk topic decide where the walk goes', async () => {
    const { runId } = await run(WALK);
    const { channels } = await get<{ channels: { username: string; status: string; stats: { postsAfterJev: number } }[] }>(`/api/runs/${runId}`);
    // Alpha has no tariff post at all, and is expanded to Beta for its harbour posts.
    expect(channels.map((c) => [c.username, c.status, c.stats.postsAfterJev])).toEqual([
      ['alpha', 'expanded', 5],
      ['beta', 'fetched', 3],
    ]);
  });

  it('keeps both answers as selections, and points the run at the one made with the criteria', async () => {
    const { collectionId, selectionId, run: done } = await run(WALK);
    const collection = await get<{ collection: { selections: { id: string; name: string | null; status: string; runId: string; costUsd: number; ofWalkTopic?: true; stages: { kept: number } }[]; snapshot: { walkTopic: Record<string, { recorded: unknown }> } } }>(`/api/collections/${collectionId}`);
    const [walk, criteria] = collection.collection.selections;
    expect(collection.collection.selections).toHaveLength(2);
    expect(criteria!.id).toBe(selectionId);
    expect(walk!.name).toBe('Walk topic');
    expect(criteria!.name).toBeNull();
    expect([walk!.status, criteria!.status]).toEqual(['finished', 'finished']);
    expect([walk!.runId, criteria!.runId]).toEqual([done.id, done.id]);
    // Harbour posts for the walk, tariff posts for the criteria.
    expect([walk!.stages.kept, criteria!.stages.kept]).toEqual([8, 5]);
    expect(collection.collection.selections.map((s) => s.ofWalkTopic)).toEqual([true, undefined]);

    const snapshots = await Promise.all(
      [walk!, criteria!].map(async (s) => (await get<{ selection: { snapshot: SelectionSnapshot } }>(`/api/selections/${s.id}`)).selection.snapshot),
    );
    expect(snapshots.map((s) => (s.criteria.topicStatement as { recorded: string }).recorded)).toEqual(['harbour life', CRITERIA]);
    expect(snapshots.map((s) => (s.criteria.filterRules as { recorded: string[] }).recorded)).toEqual([[], [RULE]]);
    expect(snapshots.map((s) => (s.thresholds.relevanceThreshold as { recorded: number }).recorded)).toEqual([0.55, 0.5]);
    expect((snapshots[1]!.startedFrom as { recorded: string }).recorded).toBe(walk!.id);
    expect(collection.collection.snapshot.walkTopic).toMatchObject({
      topicStatement: { recorded: 'harbour life' },
      coverage: { recorded: ['ports'] },
      filterRules: { recorded: [] },
    });
  });

  it('counts each topic by itself, and splits the cost', async () => {
    const { run: done, collectionId } = await run(WALK);
    const walkRequests = sentTo(WALK_DIGEST_TOPIC).length;
    expect(done.stats.funnel).toMatchObject({ postsFetched: 12, postsAfterPrefilter: 12, postsAfterJev: 5 });
    expect(done.stats.walkTopic).toMatchObject({ asked: { kept: 8, jevCalls: walkRequests } });
    expect(done.stats.cost.jevCalls).toBe(asked.length);
    // Later estimates learn what a token costs from the walk's requests alone.
    const [walkSelection] = (await selectionsOf(collectionId)).selections;
    expect(db.walkOfCollection(collectionId)).toEqual({ selectionId: walkSelection!.id, inputTokens: walkRequests * 100 });
    const { collection } = await get<{ collection: { selections: { costUsd: number }[] } }>(`/api/collections/${collectionId}`);
    expect(collection.selections.map((s) => s.costUsd)).toEqual([
      expect.closeTo(walkRequests * 0.0001, 9),
      expect.closeTo((asked.length - walkRequests) * 0.0001, 9),
    ]);
  });

  it('writes the digest from the selection made with the criteria', async () => {
    const { run: done, selectionId } = await run(WALK);
    expect(done.status).toBe('done');
    const writer = vi.mocked(llm.chat).mock.calls.map((c) => c[0]).filter((c) => c.model === 'test/writer').at(-1)!;
    expect(writer.user).toContain('tariff');
    expect(writer.user).not.toMatch(/harbour (?!tariff)/);
    expect(db.madeFromOfDigest(done.digestId!)!.selection).toMatchObject({ id: selectionId, runId: done.id });
  });

  it('asks and stores as without one when the walk topic gives the same question', async () => {
    const same: WalkTopic = { topicStatement: CRITERIA, coverage: [] };
    await run(undefined, []);
    const without = asked.map((r) => r.state);
    asked = [];
    const { collectionId, run: done } = await run(same, []);
    expect(asked.map((r) => r.state)).toEqual(without);
    const { collection } = await get<{ collection: { selections: unknown[] } }>(`/api/collections/${collectionId}`);
    expect(collection.selections).toHaveLength(1);
    expect(done.stats).not.toHaveProperty('walkTopic');
  });

  it('asks once when only blanks make the two differ', async () => {
    const { collectionId } = await run({ topicStatement: ` ${CRITERIA} `, coverage: [' '] }, ['  ']);
    expect((await selectionsOf(collectionId)).selections).toHaveLength(1);
    expect(postsSent(asked)).toHaveLength(new Set(postsSent(asked)).size);
  });

  it('is named by both selections when they are compared', async () => {
    const { runId, collectionId } = await run(WALK);
    const [walk, criteria] = (await selectionsOf(collectionId)).selections;
    const { compare } = await get<{ compare: Comparison }>(`/api/compare/${walk!.id}/${criteria!.id}`);
    expect([compare.first.runId, compare.second.runId]).toEqual([runId, runId]);
  });

  it('asks twice when only the filter rules make the two questions differ', async () => {
    const { collectionId } = await run({ topicStatement: CRITERIA, coverage: [] });
    expect(new Set(asked.map((r) => r.state.excluded_from_digest))).toEqual(new Set(['nothing in particular', RULE]));
    const { collection } = await get<{ collection: { selections: unknown[] } }>(`/api/collections/${collectionId}`);
    expect(collection.selections).toHaveLength(2);
  });
});

describe('the form for a new selection', () => {
  const walkTopicBeside = async (selectionId: string, body: object = {}) =>
    ((await app.inject({ method: 'POST', url: `/api/selections/${selectionId}/preview`, payload: body })).json() as { preview: { walkTopic: WalkTopic | null } })
      .preview.walkTopic;

  it('shows the walk topic of the collection while the criteria differ from it', async () => {
    const { collectionId, selectionId } = await run(WALK);
    expect(await walkTopicBeside(selectionId)).toEqual(WALK);
    const [walk] = (await selectionsOf(collectionId)).selections;
    expect(await walkTopicBeside(walk!.id)).toBeNull();
  });

  it('says so when the walk topic was only reconstructed', async () => {
    const { collectionId, selectionId } = await run(WALK);
    const snapshot = db.collectionSnapshot(collectionId)!;
    snapshot.walkTopic.coverage = { origin: 'reconstructed', reconstructed: ['ports'], from: 'the project' };
    const { getDb } = await import('../src/server/sqlite.js');
    getDb().prepare('UPDATE collections SET snapshot = ? WHERE id = ?').run(JSON.stringify(snapshot), collectionId);
    expect(await walkTopicBeside(selectionId)).toEqual({ ...WALK, reconstructed: true });
  });

  it('shows it for any collection once other criteria are asked for, whatever its filter rules say', async () => {
    const { selectionId } = await run();
    expect(await walkTopicBeside(selectionId)).toBeNull();
    expect(await walkTopicBeside(selectionId, { criteria: { filterRules: [] } })).toBeNull();
    expect(await walkTopicBeside(selectionId, { criteria: { topicStatement: 'orchard' } })).toEqual({ topicStatement: CRITERIA, coverage: [] });
  });
});

describe('deleting the selections of a run with a walk topic of its own', () => {
  const deletionOf = (kind: 'selections' | 'collections', id: string) => get<Deletion>(`/api/${kind}/${id}/deletion`);
  const remove = async (id: string) => {
    const { token } = await deletionOf('selections', id);
    return app.inject({ method: 'DELETE', url: `/api/selections/${id}`, payload: { token } });
  };

  it('is refused for both while the criteria are asked', async () => {
    const refused: number[] = [];
    let tried = false;
    onRequest = async (r) => {
      if (r.state.digest_topic !== CRITERIA || tried) return;
      tried = true;
      const { collectionId } = db.listRuns().find((x) => x.status === 'running')!;
      for (const { id } of (await selectionsOf(collectionId!)).selections) refused.push((await remove(id)).statusCode);
    };
    const { run: done, collectionId } = await run(WALK);
    expect(refused).toEqual([409, 409]);
    expect(done.status).toBe('done');
    expect((await selectionsOf(collectionId)).selections).toHaveLength(2);
  });

  it('names the run for each of them, and both with the collection', async () => {
    const { runId, collectionId } = await run(WALK);
    const ids = (await selectionsOf(collectionId)).selections.map((s) => s.id);
    for (const id of ids) {
      const { list } = await deletionOf('selections', id);
      expect(list.selections).toMatchObject([{ id, runId }]);
      expect(list.runs.map((r) => r.id)).toEqual([runId]);
    }
    const { list } = await deletionOf('collections', collectionId);
    expect(list.selections.map((s) => [s.id, s.runId])).toEqual(ids.map((id) => [id, runId]));
    expect(list.runs.map((r) => r.id)).toEqual([runId]);
  });

  it('leaves a run that says the walk’s is gone, with its numbers and the other selection', async () => {
    const { run: before, runId, collectionId, selectionId } = await run(WALK);
    const [walk] = (await selectionsOf(collectionId)).selections;
    expect((await remove(walk!.id)).statusCode).toBe(200);
    const after = db.getRun(runId)!;
    expect(after.deleted).toEqual(['walk_selection']);
    expect(after.stats).toEqual(before.stats);
    expect(after.selectionId).toBe(selectionId);
    expect((await selectionsOf(collectionId)).selections.map((s) => s.id)).toEqual([selectionId]);
  });

  it('still knows the walk’s selection and charges once the one with the criteria is gone', async () => {
    const { runId, collectionId, selectionId } = await run(WALK);
    const before = db.walkOfCollection(collectionId);
    expect((await remove(selectionId)).statusCode).toBe(200);
    expect(db.getRun(runId)!.deleted).toEqual(['selection', 'digest']);
    expect(db.walkOfCollection(collectionId)).toEqual(before);
  });
});
