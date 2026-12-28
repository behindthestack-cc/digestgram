import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import bigInt from 'big-integer';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { countsOf } from '../src/server/postCounts.js';

/** What a post's numbers are, from a message as Telegram's own classes hold it (#84). */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { Api, TelegramClient } = createRequire(import.meta.url)('telegram') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { RPCMessageToError } = createRequire(import.meta.url)('telegram/errors') as any;

const channel = (over: object = {}) =>
  new Api.Channel({ id: bigInt(5), accessHash: bigInt(6), title: 'Tide notes', photo: new Api.ChatPhotoEmpty(), date: 1, broadcast: true, ...over });
const withoutGroup = channel();
const withGroup = channel({ hasLink: true });
const post = (over: object = {}) =>
  new Api.Message({ id: 1, peerId: new Api.PeerChannel({ channelId: bigInt(5) }), date: 1, message: 'x', post: true, ...over });
const service = (id: number, date = 50) =>
  new Api.MessageService({ id, peerId: new Api.PeerChannel({ channelId: bigInt(5) }), date, action: new Api.MessageActionPinMessage(), post: true });
const replies = (n: number, comments = true) => new Api.MessageReplies({ comments, replies: n, repliesPts: 1 });
const reactions = (...results: [object, number][]) =>
  new Api.MessageReactions({
    results: results.map(([reaction, count]) => new Api.ReactionCount({ reaction, count })),
  });

describe('the number of comments of a post', () => {
  it('is the number Telegram gives, 0 included', () => {
    expect(countsOf(post({ replies: replies(12) }), withGroup).comments).toBe(12);
    expect(countsOf(post({ replies: replies(0) }), withGroup).comments).toBe(0);
  });

  it('is none when Telegram says that the channel has no discussion group', () => {
    expect(countsOf(post(), withoutGroup).comments).toBe('none');
    expect(countsOf(post({ replies: replies(3, false) }), withoutGroup).comments).toBe('none');
  });

  it('is unknown when the channel has a discussion group and the post comes without a number', () => {
    expect(countsOf(post(), withGroup).comments).toBe('unknown');
    expect(countsOf(post({ replies: replies(3, false) }), withGroup).comments).toBe('unknown');
  });

  it('is unknown when only a part of the channel is known, which may leave out its group', () => {
    expect(countsOf(post(), channel({ min: true })).comments).toBe('unknown');
  });

  it('is unknown when the message is no channel post, so Telegram says nothing about comments', () => {
    expect(countsOf(post({ post: false }), withoutGroup).comments).toBe('unknown');
    expect(countsOf(post({ post: false, replies: replies(3, false) }), withoutGroup).comments).toBe('unknown');
  });
});

describe('the reactions of a post', () => {
  it('are each reaction and its count, and nothing of who reacted', () => {
    const message = post({
      reactions: new Api.MessageReactions({
        results: [
          new Api.ReactionCount({ reaction: new Api.ReactionEmoji({ emoticon: '👍' }), count: 40 }),
          new Api.ReactionCount({ reaction: new Api.ReactionCustomEmoji({ documentId: bigInt('5368324170671202286') }), count: 3 }),
          new Api.ReactionCount({ reaction: new Api.ReactionPaid(), count: 7 }),
        ],
        recentReactions: [
          new Api.MessagePeerReaction({
            peerId: new Api.PeerUser({ userId: bigInt(987654321) }),
            date: 1,
            reaction: new Api.ReactionEmoji({ emoticon: '👍' }),
          }),
        ],
      }),
    });

    const counts = countsOf(message, withGroup);

    expect(counts.reactions).toEqual([
      { kind: 'emoji', emoji: '👍', count: 40 },
      { kind: 'custom', id: '5368324170671202286', count: 3 },
      { kind: 'paid', count: 7 },
    ]);
    expect(JSON.stringify(counts)).not.toContain('987654321');
  });

  it('are an empty list when there are none', () => {
    expect(countsOf(post(), withGroup).reactions).toEqual([]);
    expect(countsOf(post({ reactions: reactions([new Api.ReactionEmpty(), 1]) }), withGroup).reactions).toEqual([]);
  });
});

describe('reading the posts of a channel', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-counts-'));
  afterAll(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('takes the numbers from the one request that reads the posts', async () => {
    const config = path.join(dir, 'config.yaml');
    fs.writeFileSync(config, JSON.stringify({ storage: { dbPath: path.join(dir, 'db.sqlite'), sessionPath: path.join(dir, 'telegram.session') }, telegram: { maxRequestsPerSecond: 1000 } }));
    vi.stubEnv('CONFIG_PATH', config);
    vi.stubEnv('TELEGRAM_API_ID', '1');
    vi.stubEnv('TELEGRAM_API_HASH', 'invented');
    // The package itself runs; only its connection is replaced.
    vi.spyOn(TelegramClient.prototype, 'connect').mockResolvedValue(true);
    const invoke = vi.spyOn(TelegramClient.prototype, 'invoke').mockResolvedValue(
      new Api.messages.ChannelMessages({
        pts: 1,
        count: 2,
        messages: [
          post({ id: 2, replies: replies(4), reactions: reactions([new Api.ReactionPaid(), 7]) }),
          post({ id: 1 }),
        ],
        topics: [],
        chats: [withoutGroup],
        users: [],
      }),
    );
    const { fetchPosts } = await import('../src/server/telegram.js');

    const posts = await fetchPosts(
      { tgId: '5', username: 'tide_notes', title: 'Tide notes', participants: 1, verified: false, about: null, entity: withoutGroup },
      { limit: 10, sinceUnix: 0 },
    );

    expect(posts.map((p) => [p.msgId, p.comments, p.reactions])).toEqual([
      [2, 4, [{ kind: 'paid', count: 7 }]],
      [1, 'none', []],
    ]);
    expect(invoke.mock.calls.map(([request]) => (request as { className: string }).className)).toEqual(['messages.GetHistory']);
  });
});

describe('how far a reading of a channel reached (#163)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-reach-'));
  afterAll(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const answer = (count: number, ...messages: object[]) => new Api.messages.ChannelMessages({ pts: 1, count, messages, topics: [], chats: [withoutGroup], users: [] });

  /** `has`: how many messages Telegram says the channel has. */
  async function read(messages: object[], { has = messages.length, ...opts }: { limit: number; sinceUnix: number; has?: number }) {
    const config = path.join(dir, 'config.yaml');
    fs.writeFileSync(config, JSON.stringify({ storage: { dbPath: path.join(dir, 'db.sqlite'), sessionPath: path.join(dir, 'telegram.session') }, telegram: { maxRequestsPerSecond: 1000 } }));
    vi.stubEnv('CONFIG_PATH', config);
    vi.stubEnv('TELEGRAM_API_ID', '1');
    vi.stubEnv('TELEGRAM_API_HASH', 'invented');
    vi.spyOn(TelegramClient.prototype, 'connect').mockResolvedValue(true);
    let answered = false;
    vi.spyOn(TelegramClient.prototype, 'invoke').mockImplementation(async () => {
      if (answered) return answer(has);
      answered = true;
      return answer(has, ...messages);
    });
    const { fetchPosts } = await import('../src/server/telegram.js');
    const posts = await fetchPosts({ tgId: '5', username: 'tide_notes', title: 'Tide notes', participants: 1, verified: false, about: null, entity: withoutGroup }, opts);
    return { ids: posts.map((p) => p.msgId), reach: (posts as { reach?: string }).reach };
  }

  it('is cut when service messages used up the limit, with fewer posts than the limit', async () => {
    const got = await read([post({ id: 5, date: 100 }), service(4), post({ id: 3, date: 100 })], { limit: 3, sinceUnix: 0 });
    expect(got).toEqual({ ids: [5, 3], reach: 'cut' });
  });

  it('is cut when the limit of posts is reached', async () => {
    expect((await read([post({ id: 2, date: 100 }), post({ id: 1, date: 100 })], { limit: 2, sinceUnix: 0 })).reach).toBe('cut');
  });

  it('is whole when a message before the window is met', async () => {
    const got = await read([post({ id: 3, date: 100 }), post({ id: 2, date: 10 })], { limit: 10, sinceUnix: 50 });
    expect(got).toEqual({ ids: [3], reach: 'whole' });
  });

  it('is whole when the first post of the channel is reached', async () => {
    expect((await read([post({ id: 2, date: 100 }), post({ id: 1, date: 100 })], { limit: 10, sinceUnix: 0 })).reach).toBe('whole');
    expect(await read([], { limit: 10, sinceUnix: 0 })).toEqual({ ids: [], reach: 'whole' });
  });

  it('is cut when Telegram answers with fewer messages than the channel has', async () => {
    const got = await read([post({ id: 9, date: 100 }), post({ id: 8, date: 100 })], { limit: 10, sinceUnix: 0, has: 7 });
    expect(got).toEqual({ ids: [9, 8], reach: 'cut' });
  });

  it('is cut when a channel has exactly as many messages as the limit, and when it met only service messages', async () => {
    expect((await read([post({ id: 3, date: 100 }), service(2), post({ id: 1, date: 100 })], { limit: 3, sinceUnix: 0 })).reach).toBe('cut');
    expect(await read([service(3), service(2)], { limit: 2, sinceUnix: 0 })).toEqual({ ids: [], reach: 'cut' });
  });
});

describe('reading a channel block by block (#141)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-blocks-'));
  let hours = 0;
  let rate = 0;
  beforeEach(async () => {
    const config = path.join(dir, 'config.yaml');
    fs.writeFileSync(config, JSON.stringify({ storage: { dbPath: path.join(dir, 'db.sqlite'), sessionPath: path.join(dir, 'telegram.session') } }));
    vi.stubEnv('CONFIG_PATH', config);
    vi.stubEnv('TELEGRAM_API_ID', '1');
    vi.stubEnv('TELEGRAM_API_HASH', 'invented');
    vi.spyOn(TelegramClient.prototype, 'connect').mockResolvedValue(true);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    // The configuration is read once for the file.
    const { getConfig } = await import('../src/server/config.js');
    rate = getConfig().telegram.maxRequestsPerSecond;
    getConfig().telegram.maxRequestsPerSecond = 1;
    // An hour on for each test: the limiter remembers when it last asked.
    vi.useFakeTimers({ now: Date.now() + ++hours * 3_600_000 });
  });
  afterEach(async () => {
    const { getConfig } = await import('../src/server/config.js');
    getConfig().telegram.maxRequestsPerSecond = rate;
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  interface Asked {
    name: string;
    limit: number;
    offsetId: number;
    offsetDate: number;
    at: number;
  }
  /** Post `id` of the channel is from second 1000 + id. */
  const posts = (from: number, howMany: number) =>
    Array.from({ length: Math.max(0, Math.min(howMany, from)) }, (_, i) => post({ id: from - i, date: 1000 + from - i }));
  /** A channel of posts 1 to `has`. `instead` answers a request in its place, numbered from 1. */
  function telegram(has: number, instead: (request: number) => object | undefined = () => undefined) {
    const asked: Asked[] = [];
    vi.spyOn(TelegramClient.prototype, 'invoke').mockImplementation(async (...args: unknown[]) => {
      const r = args[0] as { className: string; limit: number; offsetId: number; offsetDate: number };
      asked.push({ name: r.className, limit: r.limit, offsetId: r.offsetId, offsetDate: r.offsetDate ?? 0, at: Date.now() });
      const other = instead(asked.length);
      if (other instanceof Error) throw other;
      const messages = other ?? posts(r.offsetId ? r.offsetId - 1 : has, r.limit);
      return new Api.messages.ChannelMessages({ pts: 1, count: has, messages, topics: [], chats: [withoutGroup], users: [] });
    });
    return asked;
  }
  const channelToRead = { tgId: '5', username: 'tide_notes', title: 'Tide notes', participants: 1, verified: false, about: null, entity: withoutGroup };
  async function read(limit: number, { sinceUnix = 0, alongside = false } = {}) {
    const { fetchPosts, getReplies } = await import('../src/server/telegram.js');
    const reading = fetchPosts(channelToRead, { limit, sinceUnix });
    const comments = alongside ? getReplies(channelToRead, 1, { offsetId: 0, addOffset: 0, limit: 100 }) : undefined;
    // Room for a request per message, so that one too many is counted and doesn't hang the test.
    await vi.advanceTimersByTimeAsync(600_000);
    await comments;
    return reading;
  }
  const gaps = (asked: Asked[]) => asked.slice(1).map((a, i) => a.at - asked[i]!.at);
  const down = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, i) => from - i);

  it('asks for 400 posts in four requests of 100, a second apart, also with comments fetched in between', async () => {
    const asked = telegram(500);
    const got = await read(400, { alongside: true });
    expect(got.map((p) => p.msgId)).toEqual(down(500, 101));
    expect(asked.filter((a) => a.name === 'messages.GetHistory').map((a) => a.limit)).toEqual([100, 100, 100, 100]);
    expect(asked.map((a) => a.name).indexOf('messages.GetReplies')).toBeLessThan(4);
    expect(asked).toHaveLength(5);
    expect(Math.min(...gaps(asked))).toBeGreaterThanOrEqual(1000);
  });

  it.each([
    { has: 250, limit: 250, limits: [100, 100, 50] },
    // A block with fewer messages than asked for is the last one, and so is an empty one.
    { has: 150, limit: 400, limits: [100, 100] },
    { has: 200, limit: 400, limits: [100, 100, 100] },
  ])('asks on from the last message of a block, $limits for $limit of $has', async ({ has, limit, limits }) => {
    const asked = telegram(has);
    const got = await read(limit);
    expect(got).toHaveLength(Math.min(has, limit));
    expect(asked.map((a) => a.limit)).toEqual(limits);
    expect(asked.slice(0, 2).map((a) => [a.offsetId, a.offsetDate])).toEqual([
      [0, 0],
      [has - 99, 1000 + has - 99],
    ]);
  });

  it('asks on from a service message that ends a block', async () => {
    const asked = telegram(500, (request) => (request === 1 ? [...posts(500, 99), service(401, 1401)] : undefined));
    const got = await read(300);
    expect(got.map((p) => p.msgId)).toEqual([...down(500, 402), ...down(400, 201)]);
    expect(asked.map((a) => [a.offsetId, a.offsetDate])).toEqual([[0, 0], [401, 1401], [301, 1301]]);
  });

  it.each([
    { where: 'in the middle of a block', oldest: 351, requests: 2 },
    { where: 'at the last message of a block', oldest: 302, requests: 2 },
    // Only the next block shows that the window has ended.
    { where: 'between two blocks', oldest: 301, requests: 3 },
  ])('asks no further once the window has ended $where', async ({ oldest, requests }) => {
    const asked = telegram(500);
    const got = await read(400, { sinceUnix: 1000 + oldest });
    expect(got.map((p) => p.msgId)).toEqual(down(500, oldest));
    expect(asked).toHaveLength(requests);
  });

  it('waits out a pause at the second block and misses no post', async () => {
    const asked = telegram(300, (request) => (request === 2 ? RPCMessageToError({ errorMessage: 'FLOOD_WAIT_45', errorCode: 420 }, {}) : undefined));
    const got = await read(300);
    expect(got.map((p) => p.msgId)).toEqual(down(300, 1));
    expect(asked.map((a) => a.offsetId)).toEqual([0, 201, 201, 101]);
    expect(gaps(asked)[1]).toBeGreaterThanOrEqual(45_000);
  });

  it('ends at a message whose id is not below the one before it', async () => {
    const asked = telegram(500, (request) => (request === 2 ? [...posts(400, 2), ...posts(399, 98)] : undefined));
    const got = await read(400);
    expect(got.map((p) => p.msgId)).toEqual(down(500, 399));
    expect(asked).toHaveLength(2);
  });
});
