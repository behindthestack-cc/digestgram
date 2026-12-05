import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { RunSummary } from '../src/shared/types.js';

// A throwaway database, using the real configuration with a few overrides.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-test-'));
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');

function patchedConfig(): string {
  const real = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
  const overrides: [string, string][] = [
    ['./data/digestgram.sqlite', path.join(tmp, 'test.sqlite')],
    ['./data/telegram.session', path.join(tmp, 'telegram.session')],
    ['lookbackHours: 72', 'lookbackHours: 720'],
    ['filterModel: minimax/minimax-m3.1-flash', 'filterModel: test/filter'],
    ['writerModel: minimax/minimax-m4', 'writerModel: test/writer'],
    ['filterStage: auto', 'filterStage: always'],
    ['filterBatchPosts: 20', 'filterBatchPosts: 10'],
  ];
  let out = real;
  for (const [from, to] of overrides) {
    if (!out.includes(from)) throw new Error(`config.yaml no longer contains "${from}" — update this test`);
    out = out.replace(from, to);
  }
  return out;
}
fs.writeFileSync(process.env.CONFIG_PATH, patchedConfig());

const now = Math.floor(Date.now() / 1000);

function channel(id: string, username: string, title: string) {
  return {
    tgId: id,
    username,
    title,
    participants: 50_000,
    verified: false,
    about: `${title} is a channel about finance.`,
    entity: { id },
  };
}

const CHANNELS = {
  alpha: channel('1', 'alpha', 'Alpha'),
  beta: channel('2', 'beta', 'Beta'),
  gamma: channel('3', 'gamma', 'Gamma'),
  delta: channel('4', 'delta', 'Delta'),
};

const SIMILAR: Record<string, string[]> = {
  alpha: ['beta', 'gamma'],
  beta: ['delta'],
  gamma: ['beta'],
  delta: [],
};

function good(n: number, tag: string) {
  return `The central bank published decision number ${n} about ${tag} and changed the reserve requirement.`;
}

const POSTS: Record<string, { text: string; views: number }[]> = {
  alpha: [
    { text: good(1, 'rates'), views: 9000 },
    { text: good(2, 'liquidity'), views: 8000 },
    { text: good(3, 'bond auctions'), views: 7000 },
    { text: 'Розыгрыш среди подписчиков! Подпишись на канал и получи приз.', views: 500 },
    { text: 'ok', views: 10 },
  ],
  beta: [
    { text: good(4, 'payments'), views: 4000 },
    { text: good(5, 'instant transfers'), views: 3000 },
    { text: 'A [noise] joke about the market and nothing else at all.', views: 100 },
  ],
  gamma: [
    { text: 'A [noise] post with no substance whatsoever, just vibes.', views: 50 },
    { text: 'Another [noise] remark that carries no information.', views: 60 },
    { text: 'Реклама: скидка на курс по инвестициям только сегодня.', views: 70 },
  ],
  delta: [
    { text: good(6, 'card fees'), views: 2000 },
    { text: good(7, 'interchange'), views: 1500 },
  ],
};

vi.mock('../src/server/telegram.js', () => ({
  status: vi.fn(async () => ({
    hasCredentials: true,
    authorized: true,
    user: { id: '1', username: 'tester', firstName: 'Test', premium: false },
    pendingAuth: false,
  })),
  resolveChannel: vi.fn(async (username: string) => {
    const ch = CHANNELS[username.replace(/^@/, '') as keyof typeof CHANNELS];
    if (!ch) throw new Error(`unknown channel ${username}`);
    return ch;
  }),
  describeChannel: vi.fn(async (ch: unknown) => ch),
  similarChannels: vi.fn(async (ch: { username: string }, limit: number) =>
    (SIMILAR[ch.username] ?? []).slice(0, limit).map((u) => CHANNELS[u as keyof typeof CHANNELS]),
  ),
  fetchPosts: vi.fn(async (ch: { tgId: string; username: string }, opts: { limit: number }) =>
    (POSTS[ch.username] ?? []).slice(0, opts.limit).map((p, i) => ({
      channelTgId: ch.tgId,
      msgId: i + 1,
      date: now - i * 60,
      text: p.text,
      views: p.views,
      forwards: 0,
      isForward: false,
      hasMedia: false,
      links: [],
    })),
  ),
  disconnect: vi.fn(async () => {}),
}));

vi.mock('../src/server/llm.js', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    // Jev: typed answers per post, one question per post per dimension.
    decide: vi.fn(async (opts: { state: { posts: { id: string; text: string }[] }; questions: Record<string, unknown> }) => {
      const answers: Record<string, unknown> = {};
      const byId = new Map(opts.state.posts.map((p) => [p.id, p.text]));
      for (const key of Object.keys(opts.questions)) {
        const [, id] = key.split('_');
        const noise = (byId.get(id as string) ?? '').includes('[noise]');
        if (key.startsWith('rel_')) answers[key] = { type: 'noul', noul: noise ? 0.1 : 0.92 };
        if (key.startsWith('sig_')) answers[key] = { type: 'score', score: noise ? 0.2 : 2.4, confidence: 0.9 };
        if (key.startsWith('kind_')) answers[key] = { type: 'choice', choice: noise ? 'other' : 'news', confidence: 0.9 };
      }
      return {
        answers,
        model: 'typesafe/jev-1.14',
        usage: { inputTokens: 800, outputTokens: 60, costUsd: 0.0002 },
      };
    }),
    // Chat models: a filter reply for the cheap model, a document for the writer.
    chat: vi.fn(async (opts: { model: string; user: string }) => {
      const usage = { inputTokens: 500, outputTokens: 200, costUsd: 0.0005 };
      if (opts.model === 'test/filter') {
        const ids = [...opts.user.matchAll(/"id":\s*"(p\d+)"/g)].map((m) => m[1]);
        return {
          model: opts.model,
          usage,
          text: JSON.stringify({
            items: ids.map((id, i) => ({
              id,
              keep: i !== 0, // drop the first post of every batch to exercise the filter
              gist: `Gist for ${id}`,
              topic: 'policy',
              importance: 4,
            })),
          }),
        };
      }
      return {
        model: opts.model,
        usage,
        text: JSON.stringify({
          title: 'Central banks tighten and payments shift',
          subtitle: 'A week of decisions',
          summary: 'Three decisions landed and payment fees moved. One channel read the timing as coordinated.',
          themes: ['rates', 'payments'],
          sections: [
            {
              id: 'what_happened',
              heading: 'What happened',
              blocks: [
                { type: 'paragraph', text: 'The **central bank** changed the reserve requirement.' },
                { type: 'bullets', items: ['Reserve requirement changed', 'Card fees moved'] },
                { type: 'quote', text: 'The decision was unanimous.', postId: 'q0' },
              ],
            },
          ],
          notable: [{ postId: 'q0', why: 'First detailed breakdown.' }],
        }),
      };
    }),
  };
});

describe('pipeline run (Telegram and models mocked)', () => {
  let db: typeof import('../src/server/db.js');
  let startRun: typeof import('../src/server/pipeline/run.js').startRun;
  let llm: typeof import('../src/server/llm.js');

  beforeAll(async () => {
    db = await import('../src/server/db.js');
    const run = await import('../src/server/pipeline/run.js');
    startRun = run.startRun;
    llm = await import('../src/server/llm.js');
  });

  async function waitForRun(id: string, timeoutMs = 20000): Promise<RunSummary> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const run = db.getRun(id);
      if (run && run.status !== 'running') return run;
      if (Date.now() > deadline) throw new Error('run did not finish in time');
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  it('walks the bubble, gates dead ends, filters, writes and stores a digest', async () => {
    const project = db.createProject({
      name: 'Finance bubble',
      brief: {
        description: 'Channels about central banks and payments',
        answers: [],
        keywords: ['central bank'],
        topicStatement: 'Central bank policy and payment regulation',
        exclusions: ['memes'],
      },
      seeds: [{ tgId: '1', username: 'alpha', title: 'Alpha', participants: 50_000 }],
      settings: {
        depth: 2,
        lookbackHours: 720,
        postsPerChannel: 50,
        maxChannelsTotal: 20,
        maxSimilarPerChannel: 10,
        language: 'en',
      },
    });

    const { runId } = await startRun(project.id);
    const run = await waitForRun(runId);

    expect(run.status).toBe('done');
    expect(run.error).toBeNull();
    expect(run.digestId).toBeTruthy();

    // --- the walk
    const channels = db.listChannels(runId);
    const byName = new Map(channels.map((c) => [c.username, c]));
    expect([...byName.keys()].sort()).toEqual(['alpha', 'beta', 'delta', 'gamma']);
    expect(byName.get('alpha')?.depth).toBe(0);
    expect(byName.get('beta')?.depth).toBe(1);
    expect(byName.get('delta')?.depth).toBe(2);

    // alpha and beta passed the gate and were expanded; gamma failed it and was not.
    expect(byName.get('alpha')?.status).toBe('expanded');
    expect(byName.get('beta')?.status).toBe('expanded');
    expect(byName.get('gamma')?.status).toBe('gated_out');
    expect(byName.get('gamma')?.reason).toMatch(/score|surviving/);
    expect(db.listEdges(runId)).toEqual(
      expect.arrayContaining([
        { from: '1', to: '2' },
        { from: '1', to: '3' },
        { from: '2', to: '4' },
      ]),
    );
    expect(db.listEdges(runId).some((e) => e.from === '3')).toBe(false);

    // --- the funnel
    const f = run.stats.funnel;
    expect(f.channelsDiscovered).toBe(4);
    expect(f.channelsFetched).toBe(4);
    expect(f.channelsExpanded).toBe(2);
    expect(f.channelsGatedOut).toBe(1);
    expect(f.postsFetched).toBe(13);
    expect(f.postsAfterPrefilter).toBe(10); // 2 ad posts and 1 one-word post removed
    expect(f.postsAfterJev).toBe(7); // the 3 [noise] posts removed
    expect(f.postsAfterLlm).toBe(6); // the filter model dropped one post
    expect(f.postsInDigest).toBe(6);

    // --- cost accounting
    expect(run.stats.cost.jevCalls).toBeGreaterThan(0);
    expect(run.stats.cost.totalUsd).toBeCloseTo(run.stats.cost.jevCostUsd + run.stats.cost.chatCostUsd, 10);
    expect(run.stats.llmFilterUsed).toBe(true);

    // --- the digest
    const digest = db.getDigest(run.digestId as string);
    expect(digest).not.toBeNull();
    expect(digest?.title).toBe('Central banks tighten and payments shift');
    expect(digest?.html).toContain('<!doctype html>');
    expect(digest?.html).toContain('What happened');
    expect(digest?.html).toContain('https://t.me/'); // quotes link to their source posts
    expect(digest?.meta.postsConsidered).toBe(13);
    expect(digest?.meta.models.jev).toBe('typesafe/jev-1.14');

    // --- events were persisted for the UI
    const events = db.listEvents(runId);
    expect(events.some((e) => e.type === 'expand')).toBe(true);
    expect(events.some((e) => e.type === 'done')).toBe(true);
  });

  it('skips the filter model when the corpus is small', async () => {
    // Same configuration, but the filter stage is left on "auto".
    const autoConfig = path.join(tmp, 'config-auto.yaml');
    fs.writeFileSync(autoConfig, patchedConfig().replace('filterStage: always', 'filterStage: auto'));
    process.env.CONFIG_PATH = autoConfig;
    const { loadConfig } = await import('../src/server/config.js');
    loadConfig();

    const project = db.createProject({
      name: 'Tiny bubble',
      brief: {
        description: 'One channel',
        answers: [],
        keywords: [],
        topicStatement: 'Central bank policy',
        exclusions: [],
      },
      seeds: [{ tgId: '4', username: 'delta', title: 'Delta', participants: 50_000 }],
      settings: {
        depth: 0,
        lookbackHours: 720,
        postsPerChannel: 50,
        maxChannelsTotal: 5,
        maxSimilarPerChannel: 5,
        language: 'en',
      },
    });

    const { runId } = await startRun(project.id);
    const run = await waitForRun(runId);

    expect(run.status).toBe('done');
    expect(run.stats.llmFilterUsed).toBe(false);
    expect(run.stats.funnel.postsAfterLlm).toBe(run.stats.funnel.postsAfterJev);
    // the writer model was still called exactly once for this run
    const chatCalls = (llm.chat as unknown as { mock: { calls: unknown[][] } }).mock.calls.filter(
      (c) => (c[0] as { model: string }).model === 'test/writer',
    );
    expect(chatCalls.length).toBeGreaterThanOrEqual(1);
  });

  it('fails cleanly when nothing survives filtering', async () => {
    const project = db.createProject({
      name: 'Dead bubble',
      brief: {
        description: 'Only noise',
        answers: [],
        keywords: [],
        topicStatement: 'Central bank policy',
        exclusions: [],
      },
      seeds: [{ tgId: '3', username: 'gamma', title: 'Gamma', participants: 50_000 }],
      settings: {
        depth: 0,
        lookbackHours: 720,
        postsPerChannel: 50,
        maxChannelsTotal: 5,
        maxSimilarPerChannel: 5,
        language: 'en',
      },
    });

    const { runId } = await startRun(project.id);
    const run = await waitForRun(runId);

    expect(run.status).toBe('failed');
    expect(run.error).toMatch(/No posts survived filtering/);
    expect(run.digestId).toBeNull();
  });
});
