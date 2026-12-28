import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import bigInt from 'big-integer';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/** How a public name is asked for, and which name a channel is known by (#140). */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { Api, TelegramClient } = createRequire(import.meta.url)('telegram') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { RPCMessageToError } = createRequire(import.meta.url)('telegram/errors') as any;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-names-'));
beforeAll(() => {
  const config = path.join(dir, 'config.yaml');
  const storage = { dbPath: path.join(dir, 'db.sqlite'), sessionPath: path.join(dir, 'telegram.session') };
  fs.writeFileSync(config, JSON.stringify({ storage, telegram: { maxRequestsPerSecond: 1000 } }));
  vi.stubEnv('CONFIG_PATH', config);
  vi.stubEnv('TELEGRAM_API_ID', '1');
  vi.stubEnv('TELEGRAM_API_HASH', 'invented');
});
beforeEach(() => {
  vi.spyOn(TelegramClient.prototype, 'connect').mockResolvedValue(true);
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => {
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true });
});

const channel = (id: number, over: object = {}) =>
  new Api.Channel({ id: bigInt(id), accessHash: bigInt(6), title: 'Tide notes', photo: new Api.ChatPhotoEmpty(), date: 1, broadcast: true, ...over });
const name = (username: string, active: boolean) => new Api.Username({ username, active });

/** Telegram, which gives `answer` to every request, or refuses it with that code. */
function telegram(answer: object | string) {
  const asked: { name: string; username?: string }[] = [];
  vi.spyOn(TelegramClient.prototype, 'invoke').mockImplementation(async (...args: unknown[]) => {
    const request = args[0] as { className: string; username?: string };
    asked.push({ name: request.className, ...(request.username ? { username: request.username } : {}) });
    if (typeof answer === 'string') throw RPCMessageToError({ errorMessage: answer, errorCode: 400 }, request);
    return answer;
  });
  return asked;
}
/** The channel holds the name; its discussion group comes along, and first. */
const heldByChannel = (holder: object) =>
  new Api.contacts.ResolvedPeer({ peer: new Api.PeerChannel({ channelId: bigInt(5) }), chats: [channel(4, { title: 'Tide talk' }), holder], users: [] });
const resolve = async (handle: string) => (await import('../src/server/telegram.js')).resolveChannel(handle);

describe('a channel asked for by its public name', () => {
  it.each(['Quay', '@Quay', 'https://t.me/Quay'])('is found by one request, also with a name of four letters: %s', async (given) => {
    const asked = telegram(heldByChannel(channel(5, { username: 'Quay' })));
    expect(await resolve(given)).toMatchObject({ tgId: '5', username: 'Quay', title: 'Tide notes' });
    expect(asked).toEqual([{ name: 'contacts.ResolveUsername', username: 'quay' }]);
  });

  it('is no channel when a person holds the name', async () => {
    telegram(new Api.contacts.ResolvedPeer({ peer: new Api.PeerUser({ userId: bigInt(9) }), chats: [], users: [new Api.User({ id: bigInt(9) })] }));
    await expect(resolve('Quay')).rejects.toMatchObject({ code: 'NOT_A_CHANNEL', message: '@Quay is not a channel.' });
  });

  it.each([
    ['USERNAME_NOT_OCCUPIED', 'No public channel named @Quay.'],
    ['USERNAME_INVALID', 'No public channel named @Quay.'],
    ['CHANNEL_PRIVATE', '@Quay is private; this account cannot read it.'],
    ['SOMETHING_NEW', 'Could not resolve @Quay: SOMETHING_NEW'],
  ])('says for %s: %s', async (code, message) => {
    telegram(code);
    await expect(resolve('Quay')).rejects.toMatchObject({ code, message });
  });
});

describe('a channel whose name is a collectible one', () => {
  it.each([
    { over: { usernames: [name('sold', false), name('tide', true), name('ebb', true)] }, known: 'tide' },
    { over: { username: 'harbour', usernames: [name('tide', true)] }, known: 'harbour' },
    { over: { usernames: [name('sold', false)] }, known: null },
  ])('is known as $known, found by name or by search', async ({ over, known }) => {
    telegram(heldByChannel(channel(5, over)));
    expect((await resolve('tide')).username).toBe(known);
    telegram(new Api.contacts.Found({ myResults: [], results: [], chats: [channel(5, over)], users: [] }));
    const { searchChannels } = await import('../src/server/telegram.js');
    expect((await searchChannels('tide')).map((c) => c.username)).toEqual([known]);
  });
});
