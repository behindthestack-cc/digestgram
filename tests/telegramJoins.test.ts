import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import bigInt from 'big-integer';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

/** What the app joins, and what it says it joined, when Telegram wants a membership (#4). */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { Api, TelegramClient } = createRequire(import.meta.url)('telegram') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { RPCMessageToError } = createRequire(import.meta.url)('telegram/errors') as any;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-joins-'));
const configFile = path.join(dir, 'config.yaml');
afterAll(() => {
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const chat = (id: number, username: string) =>
  new Api.Channel({ id: bigInt(id), accessHash: bigInt(1), title: username, username, photo: new Api.ChatPhotoEmpty(), date: 1, broadcast: true });
const reefs = { tgId: '5', username: 'reef_notes', title: 'Reef notes', participants: 1, verified: false, about: null, entity: chat(5, 'reef_notes') };
const similar = () => new Api.messages.Chats({ chats: [chat(6, 'kelp_notes')] });
const rpc = (errorMessage: string, errorCode = 400) => () => Promise.reject(RPCMessageToError(new Api.RpcError({ errorCode, errorMessage }), {}));
const wantsMembership = rpc('CHANNEL_PRIVATE');
const answers = () => Promise.resolve(similar());
const joined = () => Promise.resolve({});

const ASK = 'channels.GetChannelRecommendations';
const JOIN = 'channels.JoinChannel';
const MEMBERSHIP = '@reef_notes must be joined before Telegram returns similar channels.';

beforeAll(() => {
  vi.stubEnv('CONFIG_PATH', configFile);
  vi.stubEnv('TELEGRAM_API_ID', '1');
  vi.stubEnv('TELEGRAM_API_HASH', 'invented');
});

/**
 * The app's `similarChannels` over a library client whose answers are given in order. `joining` is what
 * config.yaml says; left out, it says nothing.
 */
async function expand(replies: (() => Promise<unknown>)[], { joining, mayJoin = true, opts = true }: { joining?: boolean; mayJoin?: boolean; opts?: boolean } = {}) {
  fs.writeFileSync(
    configFile,
    JSON.stringify({
      storage: { dbPath: path.join(dir, 'db.sqlite'), sessionPath: path.join(dir, 'telegram.session') },
      telegram: { maxRequestsPerSecond: 1000, ...(joining === undefined ? {} : { joinPublicChannels: joining }) },
    }),
  );
  const { loadConfig } = await import('../src/server/config.js');
  loadConfig();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(TelegramClient.prototype, 'connect').mockResolvedValue(true);
  const sent: string[] = [];
  let answered = 0;
  vi.spyOn(TelegramClient.prototype, 'invoke').mockImplementation((async (request: { className: string }) => {
    sent.push(request.className);
    return replies[answered++]!();
  }) as never);
  const { similarChannels } = await import('../src/server/telegram.js');
  const onJoined = vi.fn((_how: string) => void sent.push('(joined)'));
  const end = similarChannels(reefs, 10, opts ? { mayJoin, onJoined } : undefined).then(
    (found) => ({ found: found.map((c) => c.username) }),
    (error: Error) => ({ refused: error.message }),
  );
  return { end, sent, told: () => onJoined.mock.calls.map(([how]) => how) };
}

describe('a channel that Telegram wants a membership for', () => {
  it.each([
    ['joining is off', { joining: false }],
    ['the config does not say', {}],
    ['joining is off and the limit is reached', { joining: false, mayJoin: false }],
    ['the caller does not ask for joins', { joining: true, opts: false }],
  ])('is not joined when %s', async (_name, how) => {
    const got = await expand([wantsMembership], how);
    expect(await got.end).toEqual({ refused: MEMBERSHIP });
    expect(got.sent).toEqual([ASK]);
  });

  it('is not joined when the limit is reached, and says so', async () => {
    const got = await expand([wantsMembership], { joining: true, mayJoin: false });
    expect(await got.end).toEqual({ refused: 'join cap reached' });
    expect(got.sent).toEqual([ASK]);
  });

  it('is joined, told at once, and asked again', async () => {
    const got = await expand([wantsMembership, joined, answers], { joining: true });
    expect(await got.end).toEqual({ found: ['kelp_notes'] });
    expect(got.sent).toEqual([ASK, JOIN, '(joined)', ASK]);
    expect(got.told()).toEqual(['joined']);
  });

  it('counts the join although the request after it fails', async () => {
    const got = await expand([wantsMembership, joined, rpc('CHANNEL_INVALID')], { joining: true });
    expect(await got.end).toEqual({ refused: expect.stringContaining('CHANNEL_INVALID') });
    expect(got.sent).toEqual([ASK, JOIN, '(joined)', ASK]);
    expect(got.told()).toEqual(['joined']);
  });

  it.each(['USER_ALREADY_PARTICIPANT', 'CHANNEL_ALREADY_JOINED'])('is asked again, and nothing is counted, on %s', async (code) => {
    const got = await expand([wantsMembership, rpc(code), answers], { joining: true });
    expect(await got.end).toEqual({ found: ['kelp_notes'] });
    expect(got.sent).toEqual([ASK, JOIN, ASK]);
    expect(got.told()).toEqual([]);
  });

  it('counts a request that waits for the admins', async () => {
    const got = await expand([wantsMembership, rpc('INVITE_REQUEST_SENT')], { joining: true });
    expect(await got.end).toEqual({ refused: 'Cannot join @reef_notes (INVITE_REQUEST_SENT).' });
    expect(got.told()).toEqual(['asked']);
    expect(got.sent).toEqual([ASK, JOIN, '(joined)']);
  });

  it.each([
    ['a lost connection', () => Promise.reject(new Error('Not connected')), 'Not connected'],
    ['a timeout', () => new Promise(() => {}), 'Telegram did not answer in time (request).'],
  ])('counts a join that got no answer: %s', async (_name, silence, words) => {
    vi.useFakeTimers();
    const got = await expand([wantsMembership, silence], { joining: true });
    await vi.advanceTimersByTimeAsync(31_000);
    expect(await got.end).toEqual({ refused: `Join failed for @reef_notes: ${words}` });
    expect(got.sent).toEqual([ASK, JOIN, '(joined)']);
    expect(got.told()).toEqual(['unknown']);
  });

  it.each([
    ['another code of Telegram’s', rpc('CHANNELS_TOO_MUCH'), 'CHANNELS_TOO_MUCH'],
    ['a pause that is not waited out', rpc('FLOOD_WAIT_200', 420), 'Telegram asked us to slow down for 200s'],
  ])('counts nothing on %s', async (_name, answer, words) => {
    const got = await expand([wantsMembership, answer], { joining: true });
    expect(await got.end).toEqual({ refused: expect.stringContaining(`Join failed for @reef_notes: ${words}`) });
    expect(got.sent).toEqual([ASK, JOIN]);
    expect(got.told()).toEqual([]);
  });
});
