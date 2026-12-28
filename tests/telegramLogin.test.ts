import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import bigInt from 'big-integer';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { logInToFake } from './helpers/fakeLogin.js';

/**
 * The login while Telegram asks for a pause, doesn't answer or has dropped the key (#139).
 * The library's client is spied on: no network.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { Api, TelegramClient } = createRequire(import.meta.url)('telegram') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { RPCMessageToError } = createRequire(import.meta.url)('telegram/errors') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const password = createRequire(import.meta.url)('telegram/Password') as any;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-login-'));
const sessionPath = path.join(tmp, 'telegram.session');
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  JSON.stringify({
    storage: { dbPath: path.join(tmp, 'db.sqlite'), sessionPath },
    telegram: { maxRequestsPerSecond: 1000 },
  }),
);
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const OWNER = { id: '1', username: 'owner_of_the_app', firstName: 'Owner', premium: false };
const sentence = (seconds: number) => `Telegram rate-limited this action for ${seconds}s. Try again in a bit.`;
const pauseLine = (seconds: number) => `[telegram] FLOOD_WAIT ${seconds}s — not waiting`;

/** `FLOOD_WAIT_n` or another error code; `HANG` never answers; `DOWN` is a connection that isn't made. */
let next: Record<string, string[]>;
let sent: string[];
let linkUp: boolean;
let telegram: typeof import('../src/server/telegram.js');

const failure = (code: string) => RPCMessageToError({ errorMessage: code, errorCode: code.startsWith('FLOOD') ? 420 : 401 }, {});
const fails = (name: string, ...codes: string[]) => void (next[name] = codes);

async function outcome(name: string, answer: unknown) {
  const code = next[name]?.shift();
  if (code === 'HANG') return new Promise(() => {});
  if (code) throw failure(code);
  return answer;
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  next = {};
  sent = [];
  linkUp = true;

  const proto = TelegramClient.prototype;
  // As in telegram/client/TelegramClient.js, `connect`: the session is loaded, the socket stands, and only when
  // Telegram has answered GetConfig is `_connectedDeferred` resolved. client/users.js, `invoke`, waits for that
  // before every request, so after a first connect that failed there `connected` is true and nothing is answered.
  vi.spyOn(proto, 'connect').mockImplementation(async function (this: any) {
    const down = next.connect?.[0] === 'DOWN';
    if (down) next.connect!.shift();
    linkUp = !down;
    const sender = { userDisconnected: false, isConnected: () => linkUp && !sender.userDisconnected };
    this._sender = sender;
    await this.session.load();
    if (down) return false;
    await outcome('connect', true);
    this._connectedDeferred.resolve();
    return true;
  });
  vi.spyOn(proto, 'disconnect').mockImplementation(async function (this: any) {
    this._sender.userDisconnected = true;
  });
  vi.spyOn(proto, 'getMe').mockImplementation(() =>
    outcome('getMe', { id: bigInt(1), username: OWNER.username, firstName: OWNER.firstName, premium: false }),
  );
  vi.spyOn(proto, 'invoke').mockImplementation(async function (this: any, ...args: unknown[]) {
    if (this._sender.userDisconnected) throw new Error('Cannot send requests while disconnected. Please reconnect.');
    await this._connectedDeferred.promise;
    const name = (args[0] as { className: string }).className;
    sent.push(name);
    const answers: Record<string, unknown> = {
      'auth.SendCode': new Api.auth.SentCode({ type: new Api.auth.SentCodeTypeApp({ length: 5 }), phoneCodeHash: 'hash' }),
      'account.GetPassword': { hint: 'the usual' },
    };
    return outcome(name, answers[name] ?? {});
  });
  vi.spyOn(password, 'computeCheck').mockResolvedValue(new Api.InputCheckPasswordEmpty());

  vi.resetModules();
  telegram = await import('../src/server/telegram.js');
  await logInToFake();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** The end of a call, after the clock has run on. */
async function after<T>(call: Promise<T>, ms = 20_000): Promise<{ value?: T; error?: Error }> {
  const end = call.then(
    (value) => ({ value }),
    (error: Error) => ({ error }),
  );
  await vi.advanceTimersByTimeAsync(ms);
  return Promise.race([end, Promise.resolve({ error: new Error('still under way') })]);
}
const status = async () => (await after(telegram.status())).value;
const lines = () => vi.mocked(console.warn).mock.calls.map((c) => c.join(' '));
const stored = () => fs.existsSync(sessionPath) && telegram.hasSessionFile();

/** A login check that has worked before, so the name is known. */
async function known(name: boolean) {
  if (name) expect(await status()).toMatchObject({ authorized: true, user: OWNER });
}

const places = [
  ['while connecting', 'connect'],
  ['at GetState', 'updates.GetState'],
  ['at getMe', 'getMe'],
] as const;
const names = [
  ['known', true],
  ['unknown, as after a restart', false],
] as const;

describe('the login check during a pause', () => {
  const cases = [5, 300].flatMap((seconds) =>
    places.flatMap(([where, at]) => names.map(([which, name]) => ({ seconds, where, at, which, name }))),
  );

  it.each(cases)('says logged in: $seconds s $where, the name $which', async ({ seconds, at, name }) => {
    await known(name);
    if (at === 'connect') linkUp = false;
    fails(at, `FLOOD_WAIT_${seconds}`);

    expect(await status()).toMatchObject({ authorized: true, user: name ? OWNER : null });
    expect(stored()).toBe(true);
    expect(lines()).toContain(pauseLine(seconds));
    // The pause is over.
    expect(await status()).toMatchObject({ authorized: true, user: OWNER });
  });
});

describe('a pause while connecting gets one line', () => {
  it('for two login checks at once, which both say logged in', async () => {
    fails('connect', 'FLOOD_WAIT_5');

    const both = await after(Promise.all([telegram.status(), telegram.status()]));

    expect(both.value).toMatchObject([{ authorized: true }, { authorized: true }]);
    expect(lines()).toEqual([pauseLine(5)]);
  });

  it.each([
    ['the first time', false],
    ['again', true],
  ])('for a request about channels, connecting %s', async (_when, before) => {
    await known(before);
    linkUp = false;
    fails('connect', 'FLOOD_WAIT_5');

    expect((await after(telegram.searchChannels('tide'))).error?.message).toContain('A wait of 5 seconds is required');
    expect(lines()).toEqual([pauseLine(5)]);
  });
});

describe('the login check without a pause', () => {
  it.each(places)('says not logged in after no answer %s, keeps the login and asks again next time', async (_where, at) => {
    fails(at, 'HANG');

    expect(await status()).toMatchObject({ authorized: false, user: null });
    expect(stored()).toBe(true);
    expect(await status()).toMatchObject({ authorized: true, user: OWNER });
  });

  it('says not logged in when the connection is lost, and keeps the login', async () => {
    fails('connect', 'DOWN');

    expect(await status()).toMatchObject({ authorized: false, user: null });
    expect(stored()).toBe(true);
    expect(await status()).toMatchObject({ authorized: true, user: OWNER });
  });

  it('keeps the login when GetState says that the key is not registered', async () => {
    await known(true);
    fails('updates.GetState', 'AUTH_KEY_UNREGISTERED');

    expect(await status()).toMatchObject({ authorized: false, user: null });
    expect(stored()).toBe(true);
  });
});

describe('a first connection that is given up', () => {
  it('is given up for everybody who came while it was under way', async () => {
    fails('connect', 'HANG');
    void telegram.status();
    await vi.advanceTimersByTimeAsync(1000);

    expect((await after(telegram.searchChannels('tide'), 14_500)).error?.message).toBe('Telegram did not answer in time (connect).');
  });

  /** What becomes of each socket the library opens; its own `connect` and `destroy` run here. */
  const fates = [
    ['is still being made', () => {}],
    [
      'is lost again and again',
      (socket: net.Socket, made: () => void) => {
        made();
        setTimeout(() => socket.destroy(), 300);
      },
    ],
  ] as const;

  it.each(fates)('is closed for good while its socket %s', async (_which, happens) => {
    vi.mocked(TelegramClient.prototype.connect).mockRestore();
    vi.mocked(TelegramClient.prototype.disconnect).mockRestore();
    const sockets: net.Socket[] = [];
    vi.spyOn(net.Socket.prototype, 'connect').mockImplementation(function (this: net.Socket, ...args: unknown[]) {
      sockets.push(this);
      happens(this, args[2] as () => void);
      return this;
    });

    expect(await status()).toMatchObject({ authorized: false });
    const before = sockets.length;
    expect(before).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(20_000);

    expect(sockets).toHaveLength(before);
    expect(sockets.every((socket) => socket.destroyed)).toBe(true);
  });
});

/** A code is asked for by somebody whose key Telegram doesn't know. */
async function codeSent() {
  fails('updates.GetState', 'AUTH_KEY_UNREGISTERED');
  expect(await after(telegram.sendCode('+491510000000'))).toEqual({ value: { isCodeViaApp: true } });
  sent = [];
}

const steps = [
  {
    step: 'sendCode',
    request: 'auth.SendCode',
    prepare: async () => fails('updates.GetState', 'AUTH_KEY_UNREGISTERED'),
    run: () => telegram.sendCode('+491510000000'),
  },
  { step: 'verifyCode', request: 'auth.SignIn', prepare: codeSent, run: () => telegram.verifyCode('12345') },
  {
    step: 'the password hint of verifyCode',
    request: 'account.GetPassword',
    prepare: async () => {
      await codeSent();
      fails('auth.SignIn', 'SESSION_PASSWORD_NEEDED');
    },
    run: () => telegram.verifyCode('12345'),
  },
  { step: 'verifyPassword, asking for the parameters', request: 'account.GetPassword', prepare: codeSent, run: () => telegram.verifyPassword('pw') },
  { step: 'verifyPassword, checking', request: 'auth.CheckPassword', prepare: codeSent, run: () => telegram.verifyPassword('pw') },
];

describe('a pause at a login step', () => {
  it.each(steps)('of 15 seconds is waited out: $step', async ({ request, prepare, run }) => {
    await prepare();
    fails(request, 'FLOOD_WAIT_15');

    expect((await after<unknown>(run())).error).toBeUndefined();
    expect(sent.filter((name) => name === request)).toHaveLength(2);
  });

  it.each(steps)('of 45 seconds is refused at once: $step', async ({ request, prepare, run }) => {
    await prepare();
    fails(request, 'FLOOD_WAIT_45');

    expect((await after<unknown>(run(), 1000)).error?.message).toBe(sentence(45));
    expect(sent.filter((name) => name === request)).toHaveLength(1);
  });

  it.each([
    ['verifyCode', () => telegram.verifyCode('12345')],
    ['verifyPassword', () => telegram.verifyPassword('pw')],
  ] as const)('while connecting again is refused, and the login under way goes on: %s', async (_step, run) => {
    await codeSent();
    linkUp = false;
    fails('connect', 'FLOOD_WAIT_5');

    expect((await after<unknown>(run(), 1000)).error?.message).toBe(sentence(5));
    expect((await after<unknown>(run())).error).toBeUndefined();
    // The key of this login is in the client: another one could not go on with the code.
    expect(new Set(TelegramClient.prototype.connect.mock.contexts).size).toBe(1);
  });
});

describe('sendCode and its login check', () => {
  it.each(['connect', 'updates.GetState'])('refuses at a pause at %s and asks for no code', async (at) => {
    fails(at, 'FLOOD_WAIT_5');

    expect((await after(telegram.sendCode('+491510000000'), 1000)).error?.message).toBe(sentence(5));
    expect(sent).not.toContain('auth.SendCode');
    expect(lines()).toContain(pauseLine(5));
    expect(stored()).toBe(true);
  });

  it('asks for no code when somebody is logged in', async () => {
    expect((await after(telegram.sendCode('+49'))).error?.message).toBe('Already logged in.');
    expect(sent).not.toContain('auth.SendCode');
  });

  it('says that Telegram did not answer when the check gets no answer', async () => {
    fails('updates.GetState', 'HANG');

    expect((await after(telegram.sendCode('+49'))).error?.message).toBe('Telegram did not answer in time (authorization check).');
    expect(sent).not.toContain('auth.SendCode');
  });
});

describe('logout', () => {
  const loggedOut = async (ms: number) => {
    const end = await after(telegram.logout(), ms);
    expect(end.error).toBeUndefined();
    expect(stored()).toBe(false);
    expect(fs.existsSync(sessionPath)).toBe(false);
  };

  beforeEach(() => known(true));

  it('waits out a pause of 45 seconds and asks again', async () => {
    fails('auth.LogOut', 'FLOOD_WAIT_45');
    await loggedOut(50_000);
    expect(sent.filter((name) => name === 'auth.LogOut')).toHaveLength(2);
  });

  it('drops the local login after a pause of 90 seconds', async () => {
    fails('auth.LogOut', 'FLOOD_WAIT_90');
    await loggedOut(1000);
  });

  it('drops the local login after 30 seconds without an answer', async () => {
    fails('auth.LogOut', 'HANG');
    await loggedOut(31_000);
  });

  it('drops the local login when the connection hangs for 15 seconds', async () => {
    linkUp = false;
    fails('connect', 'HANG');
    await loggedOut(16_000);
  });
});
