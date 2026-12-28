import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { absolutePath, getConfig } from './config.js';
import { countRequest } from './telegramCount.js';
import { getSetting, setSetting } from './db.js';
import { countsOf } from './postCounts.js';
import { setSecret, telegramCredentials } from './secrets.js';
import { kindOfError, TelegramLog } from './telegramLog.js';
import { heldAtStop, serverIsStopping, unlessStopped } from './stop.js';
import { appVersion } from './version.js';
import type { ChannelCandidate } from '../shared/types.js';
import type { NewPost } from './db.js';
import type { Reach } from './db/readings.js';

const require = createRequire(import.meta.url);
// The MTProto client is CommonJS; require() keeps named imports reliable under ESM.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { TelegramClient, Api } = require('telegram') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { StringSession } = require('telegram/sessions') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { computeCheck } = require('telegram/Password') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { returnBigInt } = require('telegram/Helpers') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { PromisedNetSockets } = require('telegram/extensions') as any;

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

export class TelegramError extends Error {
  constructor(
    message: string,
    readonly code: string = 'TELEGRAM_ERROR',
    /** For a pause: how long Telegram asked for. */
    readonly seconds?: number,
  ) {
    super(message);
    this.name = 'TelegramError';
  }
}

export interface TgChannel {
  tgId: string;
  username: string | null;
  title: string;
  participants: number | null;
  verified: boolean;
  about: string | null;
  entity: Any;
}

interface PendingAuth {
  phone: string;
  phoneCodeHash: string;
}

let client: Any = null;
let clientCredsKey = '';
let pendingAuth: PendingAuth | null = null;
let cachedUser: { id: string; username: string | null; firstName: string | null; premium: boolean } | null = null;
let lastRequestAt = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Never let a Telegram call hang the UI or a run. A job that the stop broke off doesn't hear its end. */
async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new TelegramError(`Telegram did not answer in time (${label}).`, 'TIMEOUT')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    await heldAtStop();
  }
}

/**
 * The session file is only meaningful once a login has completed. Without this marker we
 * ignore (and drop) any leftover session: an unregistered auth key makes the client
 * reconnect in a loop and every request hang.
 */
const LOGGED_IN_KEY = 'telegram.loggedIn';

function wasLoggedIn(): boolean {
  return getSetting(LOGGED_IN_KEY) === '1';
}

function markLoggedIn(value: boolean): void {
  setSetting(LOGGED_IN_KEY, value ? '1' : null);
}

function sessionFile(): string {
  return absolutePath(getConfig().storage.sessionPath);
}

function loadSession(): string {
  if (!wasLoggedIn()) return '';
  try {
    const file = sessionFile();
    if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  } catch {
    /* fall through to an empty session */
  }
  return '';
}

function saveSession(): void {
  if (!client) return;
  try {
    const file = sessionFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, client.session.save(), { mode: 0o600 });
  } catch (err) {
    console.warn('[telegram] could not persist session:', err);
  }
}

/** Drop the local session entirely (used on logout and when Telegram invalidates the key). */
function clearSession(): void {
  client = null;
  clientCredsKey = '';
  cachedUser = null;
  pendingAuth = null;
  markLoggedIn(false);
  try {
    fs.rmSync(sessionFile(), { force: true });
  } catch {
    /* ignore */
  }
}

/** The last turn that was given out: callers that wait at once are served one after the other. */
let turn: Promise<void> = Promise.resolve();

/** Keep the account polite: at most N requests per second, plus a little jitter. */
function throttle(): Promise<void> {
  const mine = turn.then(async () => {
    const rps = Math.max(0.1, getConfig().telegram.maxRequestsPerSecond);
    const wait = lastRequestAt + 1000 / rps - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();
  });
  turn = mine.catch(() => {});
  return mine;
}

function floodSeconds(err: Any): number | null {
  if (typeof err?.seconds === 'number') return err.seconds;
  const m = /FLOOD_WAIT_(\d+)/.exec(String(err?.errorMessage ?? err?.message ?? ''));
  return m ? Number(m[1]) : null;
}

function mtprotoCode(err: Any): string {
  return String(err?.errorMessage ?? err?.message ?? 'UNKNOWN');
}

function logPause(seconds: number, waiting: boolean): void {
  console.warn(`[telegram] FLOOD_WAIT ${seconds}s — ${waiting ? 'waiting' : 'not waiting'}`);
}

/**
 * Run a Telegram call with throttling, and wait out a pause Telegram asks for (FLOOD_WAIT_n). The
 * library is told not to wait by itself, so every pause comes here, or to `unwaited`, and gets one line.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function tgCall(
  fn: () => Promise<unknown>,
  opts: { throttle?: boolean; timeoutMs?: number; maxWaitSeconds?: number } = {},
): Promise<any> {
  const maxWait = opts.maxWaitSeconds ?? getConfig().telegram.floodWaitMaxSeconds;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (opts.throttle !== false) await throttle();
    await heldAtStop();
    countRequest();
    try {
      return await withTimeout(fn(), opts.timeoutMs ?? 30_000, 'request');
    } catch (err) {
      const seconds = floodSeconds(err);
      if (seconds === null) throw err;
      const again = seconds <= maxWait && attempt < 3;
      logPause(seconds, again);
      if (!again) {
        throw new TelegramError(
          `Telegram asked us to slow down for ${seconds}s (limit ${maxWait}s). Lower the crawl size or raise telegram.floodWaitMaxSeconds in config.yaml.`,
          'FLOOD_WAIT',
          seconds,
        );
      }
      await sleep(seconds * 1000 + 750);
    }
  }
  throw new TelegramError('Telegram call failed after retries');
}

/** For a request that doesn't go through `tgCall`: a pause gets its line, and is thrown. */
async function unwaited<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (err) {
    const seconds = floodSeconds(err);
    if (seconds !== null) logPause(seconds, false);
    throw err;
  }
}

function friendlyAuthError(err: Any): TelegramError {
  const code = mtprotoCode(err);
  const map: Record<string, string> = {
    PHONE_NUMBER_INVALID: 'That phone number does not look valid. Use the international format, e.g. +4915112345678.',
    PHONE_NUMBER_BANNED: 'This phone number is banned by Telegram.',
    PHONE_NUMBER_UNOCCUPIED: 'No Telegram account is registered to this number.',
    PHONE_CODE_INVALID: 'The login code is wrong. Check the message from Telegram and try again.',
    PHONE_CODE_EXPIRED: 'The login code expired. Request a new one.',
    PHONE_CODE_HASH_EMPTY: 'Request a login code first.',
    PASSWORD_HASH_INVALID: 'The 2FA password is wrong.',
    SESSION_PASSWORD_NEEDED: 'This account has two-step verification enabled.',
    AUTH_KEY_UNREGISTERED: 'This login attempt is no longer valid. Request a new code.',
    API_ID_INVALID: 'The api_id / api_hash pair was rejected by Telegram. Double-check both values from my.telegram.org.',
    API_ID_PUBLISHED_FLOOD: 'This api_id is being used by too many clients. Create your own application on my.telegram.org.',
    PHONE_NUMBER_FLOOD: 'Too many login attempts for this number. Wait a while before trying again.',
    AUTH_RESTART: 'Telegram asked to restart the login. Try again.',
  };
  const seconds = floodSeconds(err);
  if (seconds !== null) {
    return new TelegramError(`Telegram rate-limited this action for ${seconds}s. Try again in a bit.`, 'FLOOD_WAIT', seconds);
  }
  return new TelegramError(map[code] ?? `Telegram error: ${code}`, code);
}

// ------------------------------------------------------------------ lifecycle

/**
 * The stop of the server ends the connection for good: whatever connects asks here. A job waits for the
 * exit, and a request of a page fails.
 */
async function unlessEnded(): Promise<void> {
  await heldAtStop();
  if (serverIsStopping()) throw new TelegramError('The server is stopping.', 'STOPPING');
}

/**
 * The library also connects by itself, a second after a connection broke, and its `disconnect` misses one
 * that is still being made.
 */
class EndingSocket extends PromisedNetSockets {
  async connect(...to: unknown[]): Promise<void> {
    await unlessEnded();
    await super.connect(...to);
    if (serverIsStopping()) await this.close();
    await unlessEnded();
  }
}

export function telegramClientOptions() {
  return {
    connectionRetries: 4,
    requestRetries: 2,
    // The library would sleep through a pause of up to 60 seconds and tell nobody (#139).
    floodSleepThreshold: 0,
    autoReconnect: true,
    networkSocket: EndingSocket,
    deviceModel: 'Digestgram',
    appVersion: appVersion(),
    systemVersion: process.platform,
    baseLogger: new TelegramLog(),
  };
}

/** The first connection of `client`: under way, or completed. */
let firstConnection: Promise<void> = Promise.resolve();

/**
 * A first connection that fails or hangs can leave the socket standing while the library lets every
 * request wait for ever. So that client is given up, and the next call makes a new one.
 */
async function connectFirst(c: Any): Promise<void> {
  // The library's `destroy` misses a socket that is still being made and one it is about to make again:
  // the client would come back beside the new one.
  let socket: Any;
  let givenUp = false;
  c.networkSocket = class extends EndingSocket {
    async connect(...args: unknown[]) {
      if (givenUp) throw new Error('This client was given up.');
      socket = this;
      return super.connect(...args);
    }
  };
  try {
    const done = await withTimeout(unwaited(c.connect()), 15_000, 'connect');
    if (!done) throw new TelegramError('Telegram did not answer in time (connect).', 'TIMEOUT');
  } catch (err) {
    givenUp = true;
    void socket?.close();
    void c.destroy().catch(() => {});
    if (client === c) {
      client = null;
      clientCredsKey = '';
    }
    throw err;
  }
}

/** Callers that come while the first connection is under way share it. A client that has had one is kept. */
async function connect(c: Any): Promise<void> {
  await firstConnection;
  if (c.connected) return;
  await unlessEnded();
  await unwaited(c.connect());
}

/** The client, connected. A job gets none once the server is stopping. */
const ensureClient = (): Promise<Any> => unlessStopped(connectedClient);

async function connectedClient(): Promise<Any> {
  const creds = telegramCredentials();
  if (!creds) throw new TelegramError('Telegram api_id / api_hash are not configured yet.', 'NO_CREDENTIALS');
  const key = `${creds.apiId}:${creds.apiHash}`;
  // Not after the look at `client`: two callers at once would each make one.
  if (!client?.connected) await unlessEnded();
  if (client && clientCredsKey === key) {
    const c = client;
    await connect(c);
    return c;
  }
  if (client) {
    try {
      await client.disconnect();
    } catch {
      /* ignore */
    }
  }
  client = new TelegramClient(
    new StringSession(loadSession()),
    creds.apiId,
    creds.apiHash,
    telegramClientOptions(),
  );
  client.onError = async (err: unknown) => console.warn(`[telegram] ${kindOfError(err)}`);
  clientCredsKey = key;
  const c = client;
  firstConnection = connectFirst(c);
  await firstConnection;
  saveSession();
  return c;
}

export function hasSessionFile(): boolean {
  return wasLoggedIn() && loadSession() !== '';
}

/** Seconds a login step waits for one pause. */
const LOGIN_MAX_WAIT_SECONDS = 20;

/**
 * Whether Telegram knows this key. The library’s own check turns every error into "no", a
 * pause too, so the request is sent here, and not through `tgCall`: a check doesn't wait. A pause and a
 * missing answer are thrown; every other error means not logged in, and clears nothing.
 */
async function isLoggedIn(c: Any): Promise<boolean> {
  try {
    await withTimeout(unwaited(c.invoke(new Api.updates.GetState())), 8000, 'authorization check');
    return true;
  } catch (err) {
    if (floodSeconds(err) !== null || (err instanceof TelegramError && err.code === 'TIMEOUT')) throw err;
    return false;
  }
}

/** A pause met before a login step's own request is refused like any other. */
async function refusePause<T>(what: Promise<T>): Promise<T> {
  try {
    return await what;
  } catch (err) {
    throw floodSeconds(err) === null ? err : friendlyAuthError(err);
  }
}

const loginClient = () => refusePause(withTimeout(ensureClient(), 10_000, 'connect'));

export async function status(): Promise<{
  hasCredentials: boolean;
  authorized: boolean;
  user: typeof cachedUser;
  pendingAuth: boolean;
}> {
  const creds = telegramCredentials();
  if (!creds) return { hasCredentials: false, authorized: false, user: null, pendingAuth: false };
  // Never touch the network before a login has completed: a stale key would hang here.
  if (!hasSessionFile()) {
    return { hasCredentials: true, authorized: false, user: null, pendingAuth: pendingAuth !== null };
  }
  try {
    const c = await withTimeout(ensureClient(), 8000, 'connect');
    const ok = await isLoggedIn(c);
    if (ok) {
      const me: Any = await withTimeout(unwaited(c.getMe()), 8000, 'profile');
      cachedUser = {
        id: String(me.id),
        username: me.username ?? null,
        firstName: me.firstName ?? null,
        premium: Boolean(me.premium),
      };
    } else {
      cachedUser = null;
    }
    return { hasCredentials: true, authorized: ok, user: cachedUser, pendingAuth: pendingAuth !== null };
  } catch (err) {
    if (floodSeconds(err) !== null) {
      // The stored login stays: a pause says nothing about it.
      return { hasCredentials: true, authorized: true, user: cachedUser, pendingAuth: pendingAuth !== null };
    }
    console.warn('[telegram] status check failed:', mtprotoCode(err));
    if (mtprotoCode(err) === 'AUTH_KEY_UNREGISTERED') clearSession();
    return { hasCredentials: true, authorized: false, user: null, pendingAuth: pendingAuth !== null };
  }
}

// ------------------------------------------------------------------ auth flow

export async function sendCode(phone: string): Promise<{ isCodeViaApp: boolean }> {
  const creds = telegramCredentials();
  if (!creds) throw new TelegramError('Configure api_id and api_hash first.', 'NO_CREDENTIALS');
  const c = await loginClient();
  if (await refusePause(isLoggedIn(c))) {
    throw new TelegramError('Already logged in.', 'ALREADY_AUTHORIZED');
  }
  try {
    const res = await tgCall(() => c.sendCode({ apiId: creds.apiId, apiHash: creds.apiHash }, phone), {
      throttle: false,
      timeoutMs: 20_000,
      maxWaitSeconds: LOGIN_MAX_WAIT_SECONDS,
    });
    pendingAuth = { phone, phoneCodeHash: res.phoneCodeHash };
    setSecret('telegram.phone', phone);
    return { isCodeViaApp: Boolean(res.isCodeViaApp) };
  } catch (err) {
    if (mtprotoCode(err) === 'AUTH_KEY_UNREGISTERED') clearSession();
    throw friendlyAuthError(err);
  }
}

export async function verifyCode(code: string): Promise<{ needsPassword: boolean; hint: string | null }> {
  if (!pendingAuth) throw new TelegramError('Request a login code first.', 'NO_PENDING_AUTH');
  const c = await loginClient();
  try {
    await tgCall(
      () =>
        c.invoke(
          new Api.auth.SignIn({
            phoneNumber: pendingAuth!.phone,
            phoneCodeHash: pendingAuth!.phoneCodeHash,
            phoneCode: code.trim(),
          }),
        ),
      { throttle: false, timeoutMs: 20_000, maxWaitSeconds: LOGIN_MAX_WAIT_SECONDS },
    );
    pendingAuth = null;
    markLoggedIn(true);
    saveSession();
    await status();
    return { needsPassword: false, hint: null };
  } catch (err) {
    if (mtprotoCode(err) === 'SESSION_PASSWORD_NEEDED') {
      const pwd = await askPassword(c).catch((hintErr) => {
        throw friendlyAuthError(hintErr);
      });
      return { needsPassword: true, hint: pwd?.hint ?? null };
    }
    if (mtprotoCode(err) === 'AUTH_KEY_UNREGISTERED') clearSession();
    throw friendlyAuthError(err);
  }
}

const askPassword = (c: Any) =>
  tgCall(() => c.invoke(new Api.account.GetPassword()), {
    throttle: false,
    timeoutMs: 20_000,
    maxWaitSeconds: LOGIN_MAX_WAIT_SECONDS,
  });

export async function verifyPassword(password: string): Promise<void> {
  const c = await loginClient();
  try {
    const pwd = await askPassword(c);
    // computeCheck is async: it derives the SRP answer, it does not return it synchronously.
    const check = await computeCheck(pwd, password);
    if (!check) throw new TelegramError('Could not compute the password proof for this account.', 'SRP_FAILED');
    await tgCall(() => c.invoke(new Api.auth.CheckPassword({ password: check })), {
      throttle: false,
      timeoutMs: 20_000,
      maxWaitSeconds: LOGIN_MAX_WAIT_SECONDS,
    });
    pendingAuth = null;
    markLoggedIn(true);
    saveSession();
    await status();
  } catch (err) {
    if (mtprotoCode(err) === 'AUTH_KEY_UNREGISTERED') {
      // Telegram dropped the half-finished login; start clean so a fresh code works.
      clearSession();
    }
    throw friendlyAuthError(err);
  }
}

export async function logout(): Promise<void> {
  try {
    if (client) {
      const c = client;
      await withTimeout(connect(c), 15_000, 'connect');
      await tgCall(() => c.invoke(new Api.auth.LogOut()), { throttle: false, timeoutMs: 30_000, maxWaitSeconds: 60 });
      await c.disconnect();
    }
  } catch (err) {
    console.warn('[telegram] logout failed:', mtprotoCode(err));
  } finally {
    clearSession();
  }
}

// ------------------------------------------------------------------ channels

function toChannel(entity: Any): TgChannel | null {
  if (!entity || entity.className !== 'Channel') return null;
  return {
    tgId: String(entity.id),
    // For a collectible name Telegram leaves `username` empty and lists it in `usernames`.
    username: entity.username ?? entity.usernames?.find((u: Any) => u.active)?.username ?? null,
    title: entity.title ?? 'Untitled channel',
    participants: typeof entity.participantsCount === 'number' ? entity.participantsCount : null,
    verified: Boolean(entity.verified),
    about: null,
    entity,
  };
}

export function toCandidate(ch: TgChannel): ChannelCandidate {
  return {
    tgId: ch.tgId,
    username: ch.username,
    title: ch.title,
    participants: ch.participants,
    verified: ch.verified,
    about: ch.about,
  };
}

/** Global search for public channels by keyword (used by the seed picker). */
export async function searchChannels(query: string, limit = 20): Promise<TgChannel[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const c = await ensureClient();
  const res = await tgCall(() => c.invoke(new Api.contacts.Search({ q, limit: Math.min(Math.max(limit, 5), 50) })));
  const chats: Any[] = res?.chats ?? [];
  return chats.map(toChannel).filter((x): x is TgChannel => x !== null);
}

export async function resolveChannel(usernameOrLink: string): Promise<TgChannel> {
  const c = await ensureClient();
  let handle = usernameOrLink.trim();
  handle = handle.replace(/^https?:\/\/(t\.me|telegram\.me)\//i, '');
  handle = handle.replace(/^@/, '').split(/[/?#]/)[0] ?? '';
  if (!handle) throw new TelegramError(`"${usernameOrLink}" is not a channel username or link.`, 'BAD_USERNAME');
  try {
    // Asked directly: the library takes a name of under five letters for none and never asks (#140).
    const request = new Api.contacts.ResolveUsername({ username: handle.toLowerCase() });
    const res: Any = await tgCall(() => c.invoke(request));
    // `peer` says who holds the name; `chats` can hold others beside it, and a person is in none.
    const ch = toChannel(res.chats.find((chat: Any) => String(chat.id) === String(res.peer.channelId)));
    if (!ch) throw new TelegramError(`@${handle} is not a channel.`, 'NOT_A_CHANNEL');
    return ch;
  } catch (err) {
    if (err instanceof TelegramError) throw err;
    const code = mtprotoCode(err);
    if (code === 'USERNAME_NOT_OCCUPIED' || code === 'USERNAME_INVALID') throw new TelegramError(`No public channel named @${handle}.`, code);
    if (code === 'CHANNEL_PRIVATE') throw new TelegramError(`@${handle} is private; this account cannot read it.`, code);
    throw new TelegramError(`Could not resolve @${handle}: ${code}`, code);
  }
}

/** Fetch the channel description and subscriber count. */
export async function describeChannel(ch: TgChannel): Promise<TgChannel> {
  const c = await ensureClient();
  try {
    const res = await tgCall(() => c.invoke(new Api.channels.GetFullChannel({ channel: ch.entity })));
    const full = res?.fullChat;
    return {
      ...ch,
      about: full?.about ?? ch.about,
      participants: typeof full?.participantsCount === 'number' ? full.participantsCount : ch.participants,
    };
  } catch {
    return ch;
  }
}

/** What became of a request to join that counts: joined, waiting for the admins, or not answered. */
export type Joined = 'joined' | 'asked' | 'unknown';

/** A timeout, a lost connection, an error that carries no code of Telegram's: the request may have been carried out. */
function unanswered(err: Any): boolean {
  return err instanceof TelegramError ? err.code === 'TIMEOUT' : typeof err?.errorMessage !== 'string';
}

export async function joinChannel(ch: TgChannel, onJoined: (how: Joined) => void): Promise<void> {
  const c = await ensureClient();
  try {
    await tgCall(() => c.invoke(new Api.channels.JoinChannel({ channel: ch.entity })));
  } catch (err) {
    const code = mtprotoCode(err);
    if (code === 'USER_ALREADY_PARTICIPANT' || code === 'CHANNEL_ALREADY_JOINED') return;
    if (code === 'INVITE_REQUEST_SENT') onJoined('asked');
    else if (unanswered(err)) onJoined('unknown');
    if (code === 'CHANNEL_PRIVATE' || code === 'INVITE_REQUEST_SENT') {
      throw new TelegramError(`Cannot join @${ch.username ?? ch.title} (${code}).`, code);
    }
    throw new TelegramError(`Join failed for @${ch.username ?? ch.title}: ${code}`, code);
  }
  onJoined('joined');
}

/**
 * Telegram's own "similar channels" list. Only user accounts may call this. Telegram may ask for a
 * membership, and joining is then the way to expand that channel: it happens only with
 * `telegram.joinPublicChannels` on and a caller that passes `opts` and allows it.
 */
export async function similarChannels(
  ch: TgChannel,
  limit: number,
  opts?: { mayJoin: boolean; onJoined: (how: Joined) => void },
): Promise<TgChannel[]> {
  const c = await ensureClient();
  const cfg = getConfig();
  const invoke = () => tgCall(() => c.invoke(new Api.channels.GetChannelRecommendations({ channel: ch.entity })));
  let res: Any;
  try {
    res = await invoke();
  } catch (err) {
    const code = mtprotoCode(err);
    if (code === 'CHANNEL_PRIVATE' && cfg.telegram.joinPublicChannels && ch.username && opts) {
      if (!opts.mayJoin) throw new TelegramError('join cap reached', code);
      await joinChannel(ch, opts.onJoined);
      res = await invoke();
    } else if (code === 'CHANNEL_PRIVATE') {
      throw new TelegramError(
        `@${ch.username ?? ch.title} must be joined before Telegram returns similar channels.`,
        code,
      );
    } else {
      throw new TelegramError(`Similar channels failed for @${ch.username ?? ch.title}: ${code}`, code);
    }
  }
  const chats: Any[] = res?.chats ?? [];
  const out: TgChannel[] = [];
  for (const entity of chats) {
    const mapped = toChannel(entity);
    if (mapped) out.push(mapped);
    if (out.length >= limit) break;
  }
  return out;
}

// ------------------------------------------------------------------ posts

function extractLinks(msg: Any): string[] {
  const links = new Set<string>();
  const text: string = msg.message ?? '';
  const entities: Any[] = msg.entities ?? [];
  for (const e of entities) {
    if (e.className === 'MessageEntityTextUrl' && typeof e.url === 'string') {
      links.add(e.url);
    } else if (e.className === 'MessageEntityUrl') {
      const raw = text.slice(e.offset, e.offset + e.length);
      if (raw) links.add(raw.startsWith('http') ? raw : `https://${raw}`);
    }
  }
  for (const m of text.matchAll(/\bhttps?:\/\/[^\s<>()"]+/gi)) {
    links.add(m[0]);
  }
  return [...links].slice(0, 12);
}

export type { Reach };

/**
 * Newest posts of a channel inside the lookback window. They are asked for in blocks of up to 100
 * messages, each a request of its own to `tgCall`, as the library's own iterator would ask (#141).
 */
export async function fetchPosts(ch: TgChannel, opts: { limit: number; sinceUnix: number }): Promise<NewPost[]> {
  const c = await ensureClient();
  const posts: NewPost[] = [];
  const atMost = Math.min(Math.max(opts.limit, 1), 400);
  // Service messages count towards the limit of the request, so a reading can be cut with fewer
  // posts than the limit (#163).
  let messages = 0;
  let lowest = Infinity;
  let total: number | undefined;
  let windowDone = false;
  let offsetId = 0;
  let offsetDate = 0;
  let more = true;
  while (more && messages < atMost) {
    const asked = Math.min(atMost - messages, 100);
    const request = new Api.messages.GetHistory({
      peer: ch.entity,
      offsetId,
      offsetDate,
      addOffset: 0,
      limit: asked,
      maxId: 0,
      minId: 0,
      hash: returnBigInt(0),
    });
    const answer: Any = await tgCall(() => c.invoke(request));
    if (answer.className === 'messages.MessagesNotModified') break;
    total = 'count' in answer ? answer.count : answer.messages.length;
    // A short answer is the last one, and so is an empty one.
    more = answer.messages.length >= asked;
    for (const msg of answer.messages as Any[]) {
      if (messages >= atMost) break;
      // Ids go down. One that doesn't ends the reading.
      if (msg.id >= lowest || msg.id <= 0) {
        more = false;
        break;
      }
      messages++;
      lowest = msg.id;
      offsetId = msg.id;
      offsetDate = msg.date ?? 0; // a deleted message has none
      if (msg.action) continue; // skip service messages
      const date = typeof msg.date === 'number' ? msg.date : 0;
      if (date > 0 && date < opts.sinceUnix) {
        windowDone = true;
        more = false;
        break;
      }
      const text = (msg.message ?? '').trim();
      posts.push({
        channelTgId: ch.tgId,
        msgId: Number(msg.id),
        date,
        text,
        views: Number(msg.views ?? 0),
        forwards: Number(msg.forwards ?? 0),
        isForward: Boolean(msg.fwdFrom),
        hasMedia: Boolean(msg.media),
        links: extractLinks(msg),
        ...countsOf(msg, ch.entity),
      });
      if (posts.length >= opts.limit) {
        more = false;
        break;
      }
    }
  }
  // Telegram may answer with fewer messages than there are, such as where some can't be shown in a
  // country, and that is taken for the end. A channel's first message is number 1.
  const firstPost = messages < atMost && posts.length < opts.limit && (lowest === 1 || total === undefined || messages >= total);
  const reach: Reach = windowDone || firstPost ? 'whole' : 'cut';
  return Object.assign(posts, { reach });
}

// ------------------------------------------------------------------ comments

/**
 * One block of the comments under a post, as Telegram answers it: names and all, so it goes to the
 * adapter in ./comments/ and nowhere else. Read-only, and needs no membership of the group.
 */
export async function getReplies(
  channel: TgChannel,
  postId: number,
  window: { offsetId: number; addOffset: number; limit: number },
): Promise<unknown> {
  const c = await ensureClient();
  const request = new Api.messages.GetReplies({
    peer: channel.entity,
    msgId: postId,
    offsetDate: 0,
    maxId: 0,
    minId: 0,
    hash: returnBigInt(0),
    ...window,
  });
  return tgCall(() => c.invoke(request));
}

export async function disconnect(): Promise<void> {
  if (client) {
    try {
      await client.disconnect();
    } catch {
      /* ignore */
    }
  }
}
