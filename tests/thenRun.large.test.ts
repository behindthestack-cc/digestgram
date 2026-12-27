import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline } from './fixtures/bubble.js';
import type { PostPage } from '../src/shared/postPages.js';
import { appOf } from './helpers/appOf.js';

/**
 * “Run now” at the measured thresholds of jev-1.16 (#114), which keep several times as many posts as
 * the walk's 0.55 and 0.35: what counts, pages, estimates and reads them.
 */

fs.writeFileSync(
  process.env.CONFIG_PATH!,
  patchedConfig([
    ['model: typesafe/jev-1.14', 'model: typesafe/jev-1.16'],
    // Only the same text counts as a duplicate: made-up words are alike by chance.
    ['nearDuplicateThreshold: 0.78', 'nearDuplicateThreshold: 1'],
    ["readerModel: ''", 'readerModel: test/reader'],
    ["reconcilerModel: ''", 'reconcilerModel: test/reconciler'],
  ]),
);

const STRICT = 150;
const KEPT = 4 * STRICT;

/** Pseudo-random words from a seed. */
function words(seed: number): string {
  let state = (seed + 1) * 2654435761;
  const next = () => (state = (Math.imul(state ^ (state >>> 15), 2246822519) + 0x9e3779b9) >>> 0);
  return Array.from({ length: 30 }, () => next().toString(36).replace(/\d/g, (d) => 'abcdefghij'[Number(d)]!)).join(' ');
}
/** The first quarter passes the walk's thresholds, the rest only the selection's; as many again pass neither. */
const posts = Array.from({ length: 2 * KEPT }, (_, i) => ({
  text: `${words(i)} ${i < STRICT ? '[rel=0.8] [sig=2.4]' : i < KEPT ? '[rel=0.35] [sig=0.6]' : '[rel=0.2] [sig=2.4]'}`,
  views: 10,
}));

describe('a run that keeps four times as many posts as its walk', { timeout: 120_000 }, () => {
  let db: Pipeline['db'];
  let app: FastifyInstance;
  let run: Awaited<ReturnType<typeof waitForRun>>;
  const read: string[] = [];
  const get = async (url: string) => (await app.inject({ method: 'GET', url })).json();

  beforeAll(async () => {
    const pipeline = await loadPipeline();
    db = pipeline.db;
    const { registerSelections } = await import('../src/server/selections/routes.js');
    app = appOf(registerSelections);
    (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
    setWorld({ channels: { big: channel('9', 'big', 'Big') }, similar: {}, posts: { big: posts } });
    vi.mocked(pipeline.llm.chat).mockImplementation(async (opts) => {
      const usage = { inputTokens: 100, outputTokens: 30, costUsd: 0.001 };
      if (opts.model !== 'test/reader') throw new Error(`${opts.model} isn’t asked: there is no finding`);
      read.push(...(JSON.parse(opts.user) as { posts: { text: string }[] }).posts.map((p) => p.text));
      return { model: opts.model, usage, text: '{"findings":[]}' };
    });
    const project = db.createProject({
      name: 'Large',
      brief: { description: 'One large channel', answers: [], keywords: [], topicStatement: 'Harbour', exclusions: [] },
      seeds: [{ tgId: '9', username: 'big', title: 'Big', participants: 50_000 }],
      settings: { depth: 0, lookbackHours: 720, postsPerChannel: 10_000, maxChannelsTotal: 5, maxSimilarPerChannel: 5, language: 'en' },
    });
    // The fixture's own start asks no prompt.
    const { startRun } = await import('../src/server/runNow.js');
    const { runId } = await startRun(project.id, { thenRun: 'positions' });
    run = await waitForRun(db, runId, 100_000);
    expect(run.status, run.error ?? '').toBe('done');
  }, 120_000);

  it('counts all of them for the selection, and the walk’s own for the channel', async () => {
    expect(run.stats.funnel.postsAfterJev).toBe(KEPT);
    expect(db.listChannels(run.collectionId!).map((c) => c.stats.postsAfterJev)).toEqual([STRICT]);
    expect((await get(`/api/selections/${run.selectionId}`)).selection.stages.kept).toBe(KEPT);
  });

  it('pages through all of them', async () => {
    const seen = new Set<number>();
    let after: string | null = '';
    while (after !== null) {
      const page: PostPage = await get(`/api/selections/${run.selectionId}/posts?stage=kept&limit=200${after && `&after=${after}`}`);
      expect(page.total).toBe(KEPT);
      for (const p of page.posts) seen.add(p.msgId);
      after = page.next;
    }
    expect(seen.size).toBe(KEPT);
  });

  it('estimates and reads every one of them for the prompt that follows', async () => {
    const question = await waitForRun(db, run.stats.thenRun!.runId!, 100_000);
    expect(question.status, question.error ?? '').toBe('done');
    expect(question.stats.estimate!.posts).toBe(KEPT);
    expect(question.stats.reading).toMatchObject({ posts: KEPT, postsRead: KEPT, partsFailed: 0 });
    expect(read.toSorted()).toEqual(posts.slice(0, KEPT).map((p) => p.text).toSorted());
  });
});
