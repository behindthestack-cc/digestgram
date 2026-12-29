import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { claudeStandIn } from './helpers/claudeStandIn.js';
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
    chatMock.mockResolvedValueOnce(reply(good));
    const body = (await post({ description })).json();
    expect(body.channels.map((c: { username: string }) => c.username)).toEqual(['c1', 'c2', 'c3', 'c4', 'c5', 'c6']);
    expect(body.channels.every((c: { silent: boolean }) => c.silent)).toBe(true);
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

  describe('with the switch on the Claude subscription', () => {
    let claude: ReturnType<typeof claudeStandIn>;
    /** The tools that each request got, and those it may use without being asked. */
    const tools = () =>
      claude.asked().map(({ args }) => ({
        tools: args[args.indexOf('--tools') + 1],
        allowed: args.includes('--allowedTools') ? args.slice(args.indexOf('--allowedTools') + 1) : null,
      }));

    beforeAll(async () => {
      claude = claudeStandIn();
      const { switchChatModels } = await import('../src/server/appSettings.js');
      switchChatModels(true);
    });
    afterAll(async () => {
      const { switchChatModels } = await import('../src/server/appSettings.js');
      switchChatModels(false);
      claude.remove();
    });
    beforeEach(async () => {
      const actual = await vi.importActual<typeof import('../src/server/llm.js')>('../src/server/llm.js');
      chatMock.mockImplementation(actual.chat);
    });

    it('searches the web with that tool only, asks for at most 3 searches, and gives the sources and the number of searches', async () => {
      claude.play({ answers: [{ fixture: 'search', text: good }] });
      const body = (await post({ description })).json();
      expect(body).toMatchObject({ keywords: ['ai news', 'llm'], factSheet: 'AI is big.', searchCount: 1, costUsd: 0, warnings: [] });
      // Sonnet's tokens and those of the Haiku that did the searching.
      expect(body.subscriptionTokens).toBe(4 + 1584 + 2833 + 488 + 14102 + 855);
      expect(body.sources).toHaveLength(20);
      expect(body.sources[0]).toEqual({ url: 'https://nodejs.org/id/download/releases', title: 'Node.js Releases', content: '' });
      expect(tools()).toEqual([{ tools: 'WebSearch', allowed: ['WebSearch'] }]);
      expect(claude.asked()[0]!.system).toContain('at most 3 times');
    });

    it('asks again without the search when it fails, and says so', async () => {
      claude.play({ answers: [{ fixture: 'refused' }, { fixture: 'haiku', text: good }] });
      const body = (await post({ description })).json();
      expect(body).toMatchObject({ keywords: ['ai news', 'llm'], sources: [], searchCount: 0 });
      expect(body.warnings.join(' ')).toMatch(/Web search failed.*went on without it/);
      expect(tools()).toEqual([{ tools: 'WebSearch', allowed: ['WebSearch'] }, { tools: '', allowed: null }]);
    });

    it('does not ask again after a reached limit', async () => {
      claude.play({ answers: [{ fixture: 'weekly' }] });
      const body = (await post({ description })).json();
      expect(body.warnings.join(' ')).toMatch(/weekly usage limit/);
      expect(body.warnings.join(' ')).not.toMatch(/Web search failed/);
      expect(claude.asked()).toHaveLength(1);
    });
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

describe('POST /api/planner/seeds and silent channels', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    loadConfig();
    app = appOf(registerPlanner);
    await app.ready();
  });
  afterAll(() => {
    vi.useRealTimers();
    return app.close();
  });

  /** The days since each channel's last post, by its id; null: it can't be read. One not named posted today. */
  let days: Record<string, number | null> = {};
  beforeEach(() => {
    // The model is told calendar days, which would move at midnight.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW * 1000);
    chatMock.mockReset();
    searchChannels.mockReset();
    searchChannels.mockResolvedValue([]);
    describeChannel.mockClear();
    days = {};
    fetchPosts.mockReset();
    fetchPosts.mockImplementation(async (ch) => {
      const ago = days[ch.tgId] === undefined ? 0 : days[ch.tgId];
      if (ago === null) throw new Error('private');
      return Object.assign([{ date: NOW - ago! * 86400, text: 'p' }], { reach: 'cut' as const });
    });
  });

  /** Channels c1, c2, …, c1 the largest, as the search finds them. */
  const found = (count: number) => searchChannels.mockResolvedValue(Array.from({ length: count }, (_, i) => channel(i + 1, `c${i + 1}`, 1000 - i)));
  const picks = (...names: string[]) =>
    chatMock.mockResolvedValue(reply(JSON.stringify({ picks: names.map((username) => ({ username, recommended: true, reason: `${username} is a hub` })) })));
  type Suggested = { username: string; lastPost: unknown; silent: boolean; recommended: boolean; reason: string };
  const suggest = async (extra: object = {}) => {
    const res = await app.inject({ method: 'POST', url: '/api/planner/seeds', payload: { description, topicStatement: 't', keywords: ['ai news'], ...extra } });
    return Object.fromEntries((res.json().candidates as Suggested[]).map((c) => [c.username, c]));
  };
  const recommended = (by: Record<string, Suggested>) => Object.values(by).filter((c) => c.recommended).map((c) => c.username).sort();
  const asked = () => JSON.parse(chatMock.mock.calls[0]![0].user as string).channels as { username: string; lastPost: string | null }[];
  const onDay = (ago: number) => new Date((NOW - ago * 86400) * 1000).toISOString().slice(0, 10);
  const fromLookup = (tgId: string, lastPost: unknown, extra: object = {}) => ({ tgId, username: `l${tgId}`, title: 'L', participants: 5000, verified: false, about: 'x', lastPost, ...extra });

  it('tells the model when each channel last posted, and recommends no silent one, also where the model picked it', async () => {
    found(5);
    days = { 1: 30, 3: null, 4: 1, 5: 8 };
    picks('c1', 'c2');
    const by = await suggest();
    expect(asked().map((c) => c.lastPost)).toEqual([`${onDay(30)}, 30 days ago`, `${onDay(0)}, today`, null, `${onDay(1)}, 1 day ago`, `${onDay(8)}, 8 days ago`]);
    expect(recommended(by)).toEqual(['c2', 'c3', 'c4']); // fewer than four are active or not known
    expect(by.c1).toMatchObject({ silent: true, lastPost: NOW - 30 * 86400, reason: 'c1 is a hub' });
    expect(by.c3).toMatchObject({ silent: false, lastPost: null });
  });

  it('takes a channel without any post for silent', async () => {
    found(1);
    fetchPosts.mockImplementation(async () => Object.assign([], { reach: 'whole' }) as unknown as ReturnType<typeof readingOf>);
    picks('c1');
    const by = await suggest();
    expect(asked()[0]!.lastPost).toBe('no posts');
    expect(by.c1).toMatchObject({ silent: true, lastPost: 'none', recommended: false });
  });

  it('asks only about the 14 it describes, and recommends none beyond them', async () => {
    found(16);
    picks('c15');
    const by = await suggest();
    expect(fetchPosts).toHaveBeenCalledTimes(14);
    expect(by.c15).toMatchObject({ recommended: false, lastPost: null });
    expect(recommended(by)).toEqual(['c1', 'c2', 'c3', 'c4']);
  });

  it('doesn’t ask again about a channel the lookup read, also where its date isn’t known', async () => {
    found(1);
    picks();
    const by = await suggest({ channels: [fromLookup('77', 'none'), fromLookup('78', null)] });
    expect(fetchPosts.mock.calls.map(([ch]) => ch.tgId)).toEqual(['1']);
    expect([by.l77!.lastPost, by.l77!.silent, by.l78!.lastPost, by.l78!.silent]).toEqual(['none', true, null, false]);
  });

  it('refuses a last post that can’t be a date', async () => {
    for (const lastPost of [0, -1, 1e300, 'yesterday']) {
      const payload = { topicStatement: 't', channels: [fromLookup('77', lastPost)] };
      const res = await app.inject({ method: 'POST', url: '/api/planner/seeds', payload });
      expect([lastPost, res.statusCode]).toEqual([lastPost, 400]);
    }
  });

  it('asks for no more dates after a refused pause', async () => {
    found(5);
    picks();
    const read = fetchPosts.getMockImplementation()!;
    fetchPosts.mockImplementation(async (ch, o) => {
      if (ch.tgId === '3') throw Object.assign(new Error('slow down'), { code: 'FLOOD_WAIT' });
      return read(ch, o);
    });
    const by = await suggest();
    expect(fetchPosts).toHaveBeenCalledTimes(3);
    expect(['c1', 'c2', 'c3', 'c4', 'c5'].map((c) => by[c]!.lastPost)).toEqual([NOW, NOW, null, null, null]);
  });

  it('judges by the window of the request, and never by what the page says is silent', async () => {
    found(1);
    days = { 1: 20 };
    picks('c1');
    const channelsSent = [fromLookup('77', NOW - 20 * 86400, { silent: false })];
    const byDefault = await suggest({ channels: channelsSent });
    expect([byDefault.c1!.silent, byDefault.l77!.silent]).toEqual([true, true]);
    const month = await suggest({ channels: channelsSent, lookbackHours: 720 });
    expect([month.c1!.silent, month.l77!.silent]).toEqual([false, false]);
  });
});
