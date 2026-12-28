import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { vi } from 'vitest';
import type { StartRunOptions, StartRunResult } from '../../src/server/pipeline/run.js';
import type { PostCounts } from '../../src/shared/postCounts.js';
import { DIGEST, NOTHING, choiceOf, recordedThen } from '../../src/shared/thenRun.js';
import type { RunSummary } from '../../src/shared/types.js';

// A throwaway database, using the real configuration with a few overrides.
export const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-test-'));
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');

export function patchedConfig(extra: [string, string][] = []): string {
  const real = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
  const overrides: [string, string][] = [
    ['./data/digestgram.sqlite', path.join(tmp, 'test.sqlite')],
    ['./data/telegram.session', path.join(tmp, 'telegram.session')],
    // The golden files and other expected values name the model they were made with.
    ['model: typesafe/jev-1.16', 'model: typesafe/jev-1.14'],
    ['lookbackHours: 168', 'lookbackHours: 720'],
    ['filterModel: minimax/minimax-m3.1-flash', 'filterModel: test/filter'],
    ['writerModel: minimax/minimax-m4', 'writerModel: test/writer'],
    // A question would start a scope check beside itself (#148), with requests of its own. The tests of
    // the check switch it on again.
    ['automatic: true', 'automatic: false'],
    ...extra,
  ];
  let out = real;
  for (const [from, to] of overrides) {
    if (!out.includes(from)) throw new Error(`config.yaml no longer contains "${from}" — update this test`);
    out = out.replace(from, to);
  }
  return out;
}
fs.writeFileSync(process.env.CONFIG_PATH, patchedConfig());

export const now = Math.floor(Date.now() / 1000);

export function channel(id: string, username: string, title: string) {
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

export type WorldChannel = ReturnType<typeof channel>;
export interface World {
  channels: Record<string, WorldChannel>;
  similar: Record<string, string[]>;
  /** Channels that Telegram wants a membership for before it names their similar channels. */
  needsJoin?: string[];
  posts: Record<string, ({ text: string; views: number } & Partial<PostCounts>)[]>;
}

export function good(n: number, tag: string) {
  return `The central bank published decision number ${n} about ${tag} and changed the reserve requirement.`;
}

/** The default fixture world: alpha -> beta, gamma; beta -> delta; gamma -> beta. */
export const defaultWorld: World = {
  channels: {
    alpha: channel('1', 'alpha', 'Alpha'),
    beta: channel('2', 'beta', 'Beta'),
    gamma: channel('3', 'gamma', 'Gamma'),
    delta: channel('4', 'delta', 'Delta'),
  },
  similar: {
    alpha: ['beta', 'gamma'],
    beta: ['delta'],
    gamma: ['beta'],
    delta: [],
  },
  posts: {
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
  },
};

/** The world the fakes serve. Mutable so a scenario can swap it. */
export let world: World = defaultWorld;
export function setWorld(w: World): void {
  world = w;
}

vi.mock('../../src/server/telegram.js', () => ({
  status: vi.fn(async () => ({
    hasCredentials: true,
    authorized: true,
    user: { id: '1', username: 'tester', firstName: 'Test', premium: false },
    pendingAuth: false,
  })),
  resolveChannel: vi.fn(async (username: string) => {
    const ch = world.channels[username.replace(/^@/, '')];
    if (!ch) throw new Error(`unknown channel ${username}`);
    return ch;
  }),
  describeChannel: vi.fn(async (ch: unknown) => ch),
  similarChannels: vi.fn(async (ch: { username: string }, limit: number, opts?: { mayJoin: boolean; onJoined: (how: 'joined') => void }) => {
    if (world.needsJoin?.includes(ch.username)) {
      if (!opts?.mayJoin) throw new Error('join cap reached');
      opts.onJoined('joined');
    }
    return (world.similar[ch.username] ?? []).slice(0, limit).map((u) => world.channels[u] as WorldChannel);
  }),
  fetchPosts: vi.fn(async (ch: { tgId: string; username: string }, opts: { limit: number }) =>
    (world.posts[ch.username] ?? []).slice(0, opts.limit).map((p, i) => ({
      channelTgId: ch.tgId,
      msgId: i + 1,
      date: now - i * 60,
      text: p.text,
      views: p.views,
      forwards: 0,
      isForward: false,
      hasMedia: false,
      links: [],
      ...(p.comments === undefined ? {} : { comments: p.comments }),
      ...(p.reactions === undefined ? {} : { reactions: p.reactions }),
    })),
  ),
  disconnect: vi.fn(async () => {}),
}));

const realFetch = globalThis.fetch;

vi.mock('../../src/server/llm.js', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    // No test asks the real list of models: it is empty unless the test answers `fetch` itself.
    listModels: vi.fn(async (force?: boolean) =>
      globalThis.fetch === realFetch ? { chat: [], decisions: [] } : (actual.listModels as typeof import('../../src/server/llm.js').listModels)(force),
    ),
    // Jev: typed answers per post, one question per post per dimension.
    decide: vi.fn(async (opts: { state: { posts: { id: string; text: string }[] }; questions: Record<string, unknown> }) => {
      const answers: Record<string, unknown> = {};
      const byId = new Map(opts.state.posts.map((p) => [p.id, p.text]));
      for (const key of Object.keys(opts.questions)) {
        const [, id] = key.split('_');
        const text = byId.get(id as string) ?? '';
        const noise = text.includes('[noise]');
        // Scenario posts can pin Jev's answers: "[rel=0.3]" and "[sig=1.2]" (signal on the 0..3 scale).
        const rel = text.match(/\[rel=([0-9.]+)\]/);
        const sig = text.match(/\[sig=([0-9.]+)\]/);
        if (key.startsWith('rel_')) answers[key] = { type: 'noul', noul: rel ? Number(rel[1]) : noise ? 0.1 : 0.92 };
        if (key.startsWith('sig_')) answers[key] = { type: 'score', score: sig ? Number(sig[1]) : noise ? 0.2 : 2.4, confidence: 0.9 };
        if (key.startsWith('kind_')) answers[key] = { type: 'choice', choice: noise ? 'other' : 'news', confidence: 0.9 };
      }
      return {
        answers,
        model: 'typesafe/jev-1.14',
        usage: { inputTokens: 800, outputTokens: 60, costUsd: 0.0002 },
      };
    }),
    // Chat models: the document back for the proofreading pass, rows for the readers, a document for the writer.
    chat: vi.fn(async (opts: { model: string; system?: string; user: string }) => {
      const usage = { inputTokens: 500, outputTokens: 200, costUsd: 0.0005 };
      // The proofreading pass: the document comes back unchanged.
      if (opts.system?.startsWith('You are a proofreader')) return { model: opts.model, usage, text: opts.user };
      // The filter model of release 0.5.0, which the digest A/B script still asks: it drops the first
      // post of every batch.
      if (opts.user.startsWith('Digest topic')) {
        const ids = [...opts.user.matchAll(/"id":\s*"(p\d+)"/g)].map((m) => m[1]);
        const items = ids.map((id, i) => ({ id, keep: i !== 0, gist: `Gist for ${id}`, topic: 'policy', importance: 4 }));
        return { model: opts.model, usage, text: JSON.stringify({ items }) };
      }
      // The readers of a digest: one item for each post of the part. A part holding a post marked
      // [filter=fail] fails as a whole; a post marked [omit] gets no item; [imp=N] sets the importance.
      if (opts.system?.startsWith('You are the filtering editor')) {
        if (opts.user.includes('[filter=fail]')) throw new Error('reader failed on purpose');
        const { posts } = JSON.parse(opts.user) as { posts: { post: number; text: string }[] };
        return {
          model: opts.model,
          usage,
          text: JSON.stringify({
            items: posts
              .filter((p) => !p.text.includes('[omit]'))
              .map((p) => ({ post: p.post, gist: `Gist of post ${p.post}`, topic: 'policy', importance: Number(p.text.match(/\[imp=(\d)\]/)?.[1] ?? 4) })),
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

export interface Pipeline {
  db: typeof import('../../src/server/db.js');
  startRun(projectId: string, options?: StartRunOptions): Promise<StartRunResult>;
  llm: typeof import('../../src/server/llm.js');
}

/** Import the pipeline after the fakes are registered. */
export async function loadPipeline(): Promise<Pipeline> {
  const db = await import('../../src/server/db.js');
  const { startWalk } = await import('../../src/server/pipeline/run.js');
  const llm = await import('../../src/server/llm.js');
  // A walk followed by the digest or by nothing, with no scope check.
  const startRun: Pipeline['startRun'] = (projectId, options = {}) =>
    startWalk(projectId, options, {
      chosenThen(project, requested) {
        const choice = choiceOf(project, requested);
        if (choice !== DIGEST && choice !== NOTHING) throw new Error('loadPipeline() asks no prompt: load runNow.ts.');
        return { choice, then: recordedThen(choice) };
      },
      askThen: () => Promise.reject(new Error('loadPipeline() asks no prompt: load runNow.ts.')),
      startCheck: () => {},
    });
  return { db, startRun, llm };
}

export async function waitForRun(db: Pipeline['db'], id: string, timeoutMs = 20000): Promise<RunSummary> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const run = db.getRun(id);
    if (run && run.status !== 'running') return run;
    if (Date.now() > deadline) throw new Error('run did not finish in time');
    await new Promise((r) => setTimeout(r, 5));
  }
}
