import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { channel, loadPipeline, patchedConfig, setWorld, tmp, waitForRun, type Pipeline } from './fixtures/bubble.js';
import { appOf } from './helpers/appOf.js';

/**
 * A run larger than the post caps the pipeline used to read with (#62): 5,000 survivors, 5,000 stored
 * verdicts in the replay and 6,000 sources. Its best posts are also its oldest, so a read that stops
 * at the newest posts loses exactly the ones the digest is written from.
 */

const OLD_CAP_SURVIVORS = 5000;
const OLD_CAP_SOURCES = 6000;
const BEST = 12;

/** Forty pseudo-random words from a seed, so the near-duplicate prefilter keeps (almost) every post. */
function words(seed: number): string {
  let state = (seed + 1) * 2654435761;
  const next = () => (state = (Math.imul(state ^ (state >>> 15), 2246822519) + 0x9e3779b9) >>> 0);
  return Array.from({ length: 40 }, () => next().toString(36).replace(/\d/g, (d) => 'abcdefghij'[Number(d)] as string)).join(' ');
}

/** Newest first, as Telegram returns them. */
const posts = [
  ...Array.from({ length: 5800 }, (_, i) => ({ text: `Survivor ${words(i)} [rel=0.6] [sig=1.5]`, views: 10 })),
  ...Array.from({ length: 1200 }, () => ({ text: 'ok', views: 1 })),
  ...Array.from({ length: BEST }, (_, i) => ({ text: `Best ${words(90_000 + i)} [rel=0.99] [sig=3.0]`, views: 9000 - i })),
];

const NOTABLE = ['q0', 'q1', 'q2', 'q3', 'q4'];

describe('a run with more posts than the old read caps', { timeout: 120_000 }, () => {
  let pipeline: Pipeline;
  let chatImpl: NonNullable<ReturnType<ReturnType<typeof vi.mocked<Pipeline['llm']['chat']>>['getMockImplementation']>>;
  let runId: string;
  let writerPrompt: string;

  const chatMock = () => vi.mocked(pipeline.llm.chat);
  const writerPrompts = () => chatMock().mock.calls.map(([o]) => o).filter((o) => o.model === 'test/writer').map((o) => o.user);

  beforeAll(async () => {
    pipeline = await loadPipeline();
    chatImpl = chatMock().getMockImplementation() as typeof chatImpl;
    process.env.CONFIG_PATH = path.join(tmp, 'config-large.yaml');
    fs.writeFileSync(process.env.CONFIG_PATH, patchedConfig());
    (await import('../src/server/config.js')).loadConfig();
    setWorld({ channels: { big: channel('9', 'big', 'Big') }, similar: {}, posts: { big: posts } });

    // The writer names five notable posts instead of the fixture's one.
    chatMock().mockImplementation(async (opts) => {
      const res = await chatImpl(opts);
      if (opts.model !== 'test/writer') return res;
      return { ...res, text: JSON.stringify({ ...JSON.parse(res.text), notable: NOTABLE.map((postId) => ({ postId, why: `Why ${postId}.` })) }) };
    });

    const project = pipeline.db.createProject({
      name: 'Large',
      brief: { description: 'One large channel', answers: [], keywords: [], topicStatement: 'Policy', exclusions: [] },
      seeds: [{ tgId: '9', username: 'big', title: 'Big', participants: 50_000 }],
      settings: { depth: 0, lookbackHours: 720, postsPerChannel: 10_000, maxChannelsTotal: 5, maxSimilarPerChannel: 5, language: 'en' },
    });
    ({ runId } = await pipeline.startRun(project.id));
    const run = await waitForRun(pipeline.db, runId, 100_000);
    expect(run.error).toBeNull();
    expect(run.stats.funnel.postsFetched).toBeGreaterThan(OLD_CAP_SOURCES);
    expect(run.stats.funnel.postsAfterJev).toBeGreaterThan(OLD_CAP_SURVIVORS + BEST);
    writerPrompt = writerPrompts()[0] as string;
  }, 120_000);

  afterEach(() => chatMock().mockClear());

  /** The message ids of the best posts: the last ones the channel returned. */
  const isBest = (postId: string) => Number(postId.split(':')[1]) > posts.length - BEST;

  it('reads every survivor, however old', () => {
    // The fixture's filter model drops the first post of a batch; the writer sees the start of each post.
    for (const p of posts.slice(-BEST).slice(1, 6)) expect(writerPrompt).toContain(p.text.slice(0, 200));
  });

  it('keeps every notable entry of the digest and its source', () => {
    const digest = pipeline.db.getDigest(pipeline.db.getRun(runId)!.digestId as string)!;
    expect(digest.doc.notable).toHaveLength(NOTABLE.length);
    expect(digest.doc.notable.every((n) => isBest(n.postId))).toBe(true);
    const [, notable = ''] = digest.html.match(/<ol class="notable">([\s\S]*?)<\/ol>/) ?? [];
    const [, sources = ''] = digest.html.match(/<ol class="sources">([\s\S]*?)<\/ol>/) ?? [];
    for (const n of digest.doc.notable) {
      const link = `https://t.me/big/${n.postId.split(':')[1]}"`;
      expect(notable).toContain(link);
      expect(sources).toContain(link);
    }
  });

  it("replays the run's own writer input", async () => {
    const { replayWriterInput } = await import('../src/server/pipeline/replay.js');
    const { writeDigest } = await import('../src/server/pipeline/writer.js');
    const { input } = await replayWriterInput(runId);
    chatMock().mockClear();
    await writeDigest(input);
    expect(writerPrompts()[0]).toBe(writerPrompt);
  });

  it('answers the posts endpoint with a page of 300, or as many as a limit from 1 asks for', async () => {
    const { registerRuns } = await import('../src/server/api/runs.js');
    const app = appOf(registerRuns);
    const ask = (query: string) => app.inject({ method: 'GET', url: `/api/runs/${runId}/posts${query}` });
    const length = async (query: string) => (await ask(query)).json().posts.length;
    expect(await length('')).toBe(300);
    expect(await length('?limit=1')).toBe(1);
    expect(await length('?limit=300')).toBe(300);
    expect(await length('?limit=1000000')).toBeGreaterThan(OLD_CAP_SOURCES);
    for (const wrong of ['0', '-1', '1.5', '1e3', 'abc', '', '9007199254740992', '1&limit=2']) {
      const res = await ask(`?limit=${wrong}`);
      expect([res.statusCode, res.json()], wrong).toEqual([400, { error: '"limit" must be a whole number from 1.' }]);
    }
    await app.close();
  });
});
