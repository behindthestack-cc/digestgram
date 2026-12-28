import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { appOf } from './helpers/appOf.js';

// The planner lookup through the HTTP API, with the gateway and Telegram mocked (spec #38, #50).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-lookup-'));
const real = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  real
    .replace('./data/digestgram.sqlite', path.join(tmp, 'test.sqlite'))
    .replace('./data/telegram.session', path.join(tmp, 'telegram.session')),
);

const chatMock = vi.fn();
vi.mock('../src/server/llm.js', async (orig) => ({ ...(await orig<typeof import('../src/server/llm.js')>()), chat: chatMock }));

const channel = (n: number, username: string | null, participants: number) => ({
  tgId: String(n),
  username,
  title: `Chan ${n}`,
  participants,
  verified: false,
  about: null,
  entity: { n },
});
const channels = [channel(1, 'small', 100), channel(2, 'big', 9000), channel(3, 'mid', 500), channel(4, 'huge', 50000), channel(5, null, 99999)];
const tgState = { authorized: true };
const searchChannels = vi.fn(async (_q: string) => channels);
const NOW = Math.floor(Date.now() / 1000);
/** The days since each channel's last post, by its id; one not named posted today. */
let quiet: Record<string, number> = {};
const readingOf = (ch: { tgId: string }) =>
  Object.assign(
    Array.from({ length: 10 }, (_, i) => ({ date: NOW - (quiet[ch.tgId] ?? 0) * 86400 - i, text: `post ${i} of ${ch.tgId} ` + 'x'.repeat(2000) })),
    { reach: 'cut' as const },
  );
const fetchPosts = vi.fn(async (ch: { tgId: string }, _o: unknown) => readingOf(ch));
const describeChannel = vi.fn(async (c: { title: string }) => ({ ...c, about: `About ${c.title}` }));
vi.mock('../src/server/telegram.js', () => ({
  status: async () => ({ hasCredentials: true, authorized: tgState.authorized, user: null, pendingAuth: false }),
  searchChannels,
  fetchPosts,
  describeChannel,
  toCandidate: (c: { tgId: string; username: string | null; title: string; participants: number | null; verified: boolean; about: string | null }) => ({
    tgId: c.tgId, username: c.username, title: c.title, participants: c.participants, verified: c.verified, about: c.about,
  }),
}));

const { registerPlanner } = await import('../src/server/api/planner.js');
const { getConfig, loadConfig } = await import('../src/server/config.js');

const reply = (text: string, extra: Record<string, unknown> = {}) => ({
  text,
  model: 'm',
  usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.03 },
  citations: [{ url: 'https://a.example', title: 'A', content: 'about a' }],
  searchCount: 5,
  ...extra,
});
const good = JSON.stringify({ keywords: ['ai news', 'llm'], factSheet: 'AI is big.' });
const description = 'A bubble of AI news channels';

describe('POST /api/planner/lookup', () => {
  let app: FastifyInstance;
  const post = async (payload: unknown) => app.inject({ method: 'POST', url: '/api/planner/lookup', payload: payload as object });

  beforeAll(async () => {
    loadConfig();
    app = appOf(registerPlanner);
    await app.ready();
  });
  afterAll(() => app.close());
  beforeEach(() => {
    chatMock.mockReset();
    searchChannels.mockClear();
    fetchPosts.mockReset();
    fetchPosts.mockImplementation(async (ch) => readingOf(ch));
    quiet = {};
    tgState.authorized = true;
    getConfig().llm.plannerWebSearch = true;
  });

  it('rejects a description that is too short', async () => {
    expect((await post({ description: 'hi' })).statusCode).toBe(400);
  });

  it('returns keywords, fact sheet, sources, channels with excerpts, search count and cost', async () => {
    chatMock.mockResolvedValueOnce(reply(good));
    const res = await post({ description });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({
      keywords: ['ai news', 'llm'],
      factSheet: 'AI is big.',
      sources: [{ url: 'https://a.example', title: 'A', content: 'about a' }],
      searchCount: 5,
      costUsd: 0.03,
      warnings: [],
    });
    // The three largest channels with a username, ten posts each, truncated, never joined.
    expect(body.channels.map((c: { username: string }) => c.username)).toEqual(['huge', 'big', 'mid']);
    expect(body.channels[0].excerpts).toHaveLength(10);
    expect(body.channels[0].excerpts[0].length).toBeLessThan(500);
    expect(body.channels[0]).not.toHaveProperty('entity');
    expect(fetchPosts).toHaveBeenCalledTimes(3);
    expect(searchChannels).toHaveBeenCalledWith('ai news', expect.any(Number));
  });

  it('calls the planner once, with web search and the planner effort', async () => {
    chatMock.mockResolvedValueOnce(reply(good));
    await post({ description });
    expect(chatMock).toHaveBeenCalledTimes(1);
    expect(chatMock.mock.calls[0]![0]).toMatchObject({ webSearch: true, json: true, reasoningEffort: 'high' });
  });

  it('sends no tool when llm.plannerWebSearch is false', async () => {
    getConfig().llm.plannerWebSearch = false;
    chatMock.mockResolvedValueOnce({ ...reply(good), citations: undefined, searchCount: undefined });
    const res = await post({ description });
    expect(chatMock.mock.calls[0]![0].webSearch).toBeFalsy();
    expect(res.json()).toMatchObject({ sources: [], searchCount: 0 });
  });

  it('skips Telegram with a warning when it is not connected', async () => {
    tgState.authorized = false;
    chatMock.mockResolvedValueOnce(reply(good));
    const body = (await post({ description })).json();
    expect(body.channels).toEqual([]);
    expect(body.warnings.join(' ')).toMatch(/Telegram is not connected/);
    expect(searchChannels).not.toHaveBeenCalled();
  });

  /** The channels the lookup returned, as "name silent" or "name". */
  const read = async () => {
    chatMock.mockResolvedValueOnce(reply(good));
    const body = (await post({ description })).json();
    return (body.channels as { username: string; silent: boolean }[]).map((c) => (c.silent ? `${c.username} silent` : c.username));
  };
  // More channels than the lookup ever reads, c1 the largest.
  const many = Array.from({ length: 8 }, (_, i) => channel(i + 1, `c${i + 1}`, 1000 - i));

  it('goes on past a silent channel among the three largest, and says when each last posted', async () => {
    quiet = { 4: 30 };
    chatMock.mockResolvedValueOnce(reply(good));
    const body = (await post({ description })).json();
    expect(body.channels.map((c: { username: string; lastPost: number; silent: boolean }) => [c.username, c.lastPost, c.silent])).toEqual([
      ['huge', NOW - 30 * 86400, true],
      ['big', NOW, false],
      ['mid', NOW, false],
      ['small', NOW, false],
    ]);
  });

  it('reads six channels and no more when all are silent', async () => {
    searchChannels.mockResolvedValueOnce(many).mockResolvedValueOnce([]);
    quiet = Object.fromEntries(many.map((c) => [c.tgId, 30]));
    expect(await read()).toEqual(['c1', 'c2', 'c3', 'c4', 'c5', 'c6'].map((c) => `${c} silent`));
    expect(fetchPosts).toHaveBeenCalledTimes(6);
  });

  it('counts a channel it couldn’t read among the three, its last post not known', async () => {
    searchChannels.mockResolvedValueOnce(many).mockResolvedValueOnce([]);
    fetchPosts.mockRejectedValueOnce(new Error('private'));
    chatMock.mockResolvedValueOnce(reply(good));
    const body = (await post({ description })).json();
    expect(body.channels.map((c: { username: string }) => c.username)).toEqual(['c1', 'c2', 'c3']);
    expect(body.channels[0]).toMatchObject({ lastPost: null, silent: false });
  });

  it('fills each read channel\'s description, so seed ranking sees it', async () => {
    chatMock.mockResolvedValueOnce(reply(good));
    const body = (await post({ description })).json();
    expect(body.channels.map((c: { about: string }) => c.about)).toEqual(['About Chan 4', 'About Chan 2', 'About Chan 3']);
  });

  it('the repair round carries the description and the reason the answer was rejected', async () => {
    chatMock.mockResolvedValueOnce(reply('not json at all')).mockResolvedValueOnce(reply(good));
    const body = (await post({ description })).json();
    expect(body.keywords).toEqual(['ai news', 'llm']);
    const repair = chatMock.mock.calls[1]![0].user as string;
    expect(repair).toContain(description);
    expect(repair).toContain('Your previous answer was rejected:');
    expect(repair.endsWith('Return corrected JSON only.')).toBe(true);
  });

  it('says when the model answered but not usably, and when it was unreachable', async () => {
    chatMock.mockResolvedValue(reply('still not json'));
    const bad = (await post({ description })).json();
    expect(bad.warnings.join(' ')).toMatch(/did not return usable JSON/);
    expect(bad.warnings.join(' ')).not.toMatch(/could not be reached/);
    chatMock.mockReset();
    chatMock.mockRejectedValue(new Error('network down'));
    const down = (await post({ description })).json();
    expect(down.warnings.join(' ')).toMatch(/could not be reached/);
  });

  it('an unusable (non-JSON) reply is a planner answer problem: no web search warning, no second round of calls', async () => {
    chatMock.mockResolvedValue(reply('still not json'));
    const body = (await post({ description })).json();
    expect(chatMock).toHaveBeenCalledTimes(2); // the call and its one repair round
    expect(body.warnings.join(' ')).not.toMatch(/Web search failed/);
    expect(body.warnings.join(' ')).toMatch(/did not return usable JSON/);
  });

  it('goes on without web search when the search call fails', async () => {
    chatMock.mockRejectedValueOnce(new Error('search tool down')).mockResolvedValueOnce({ ...reply(good), citations: undefined, searchCount: undefined });
    const body = (await post({ description })).json();
    expect(chatMock).toHaveBeenCalledTimes(2);
    expect(chatMock.mock.calls[1]![0].webSearch).toBeFalsy();
    expect(body.keywords).toEqual(['ai news', 'llm']);
    expect(body.sources).toEqual([]);
    expect(body.warnings.join(' ')).toMatch(/Web search failed/);
  });

  it('counts the cost of calls that failed after paid attempts (#63)', async () => {
    const paid = (costUsd: number) => Object.assign(new Error('empty response'), { usage: { inputTokens: 10, outputTokens: 5, costUsd } });
    chatMock.mockRejectedValueOnce(paid(0.2)).mockResolvedValueOnce(reply(good));
    expect((await post({ description })).json().costUsd).toBeCloseTo(0.23, 6);
    chatMock.mockRejectedValueOnce(paid(0.2)).mockRejectedValueOnce(paid(0.1));
    const down = (await post({ description })).json();
    expect(down.costUsd).toBeCloseTo(0.3, 6);
    expect(down.warnings.join(' ')).toMatch(/could not be reached/);
  });
});

describe('POST /api/planner/seeds with lookup channels', () => {
  it('reuses the lookup channels, with their description, in the seed ranking', async () => {
    chatMock.mockReset();
    chatMock.mockRejectedValue(new Error('no ranking'));
    const app = appOf(registerPlanner);
    await app.ready();
    const lookupChannels = [{ tgId: '77', username: 'found', title: 'Found', participants: 1234, verified: false, about: 'x', excerpts: ['p'] }];
    searchChannels.mockClear();
    searchChannels.mockResolvedValueOnce([]);
    const res = await app.inject({
      method: 'POST',
      url: '/api/planner/seeds',
      payload: { description, topicStatement: 't', keywords: ['ai news'], coverage: ['a'], channels: lookupChannels },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().candidates.map((c: { username: string }) => c.username)).toContain('found');
    // (the ranking call is rejected above; the request it got is what matters)
    expect(chatMock.mock.calls[0]![0].user).toContain('"about": "x"');
    await app.close();
  });
});
