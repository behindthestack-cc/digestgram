/**
 * An invented Telegram at the library's client, in a server process under the real src/server/telegram.ts;
 * see preloadFakeRun.ts. It prints what it is asked (`TG ASKED …`) and when it is connected to and left.
 * With "TG HELD" it says that a request waits for the server to leave. It is left as `LIBRARY` says:
 * `at-once`, and a request that waits then breaks off, or `slow`ly, and all requests are still answered
 * meanwhile. The library does neither: it leaves a waiting request without an answer and refuses new ones
 * at once, which would hide what the app still asks (telegramStop.test.ts has the library itself).
 * `HOLD_READ` holds the second block of that reading of posts, counted from 1, whose blocks are all
 * full; `PAUSE_READ` has that reading answered with a pause, which is over in under a second;
 * `HOLD_JOIN` holds the similar channels of that channel, which then has to be joined; `HOLD_SEARCH` the
 * channel search for that word. Any other channel search is never answered.
 */
import { createRequire } from 'node:module';
import { logInToFake } from './fakeLogin.js';

const require = createRequire(import.meta.url);
/* eslint-disable @typescript-eslint/no-explicit-any */
const { TelegramClient } = require('telegram') as any;
const { RPCMessageToError } = require('telegram/errors') as any;

const slow = process.env.LIBRARY === 'slow';
let connected = false;
let leave: () => void;
const leaving = new Promise<void>((resolve) => (leave = resolve));
const names: string[] = [];
let readings = 0;

const notConnected = () => new Error('Cannot send requests while disconnected. Please reconnect.');
const never = () => new Promise<never>(() => {});
const asked = (what: string) => {
  console.log(`TG ASKED ${what}`);
  if (!connected) throw notConnected();
};
async function held(): Promise<void> {
  console.log('TG HELD');
  await leaving;
  if (!connected) throw notConnected();
}
const channel = (username: string) => {
  if (!names.includes(username)) names.push(username);
  return { className: 'Channel', id: names.indexOf(username) + 1, username, title: username, participantsCount: 1000 };
};
const NEWEST = 1000;
const TEXTS = [
  'The harbour wall was repaired with granite blocks on Monday.',
  'Mussel beds below the lighthouse have doubled since spring.',
  'A new tide gauge now reports the water level every ten minutes.',
];

/** One block of a channel's posts, the newest first. */
async function posts({ peer, offsetId, limit }: { peer: { username: string }; offsetId: number; limit: number }) {
  if (offsetId === 0) readings++;
  asked(`${offsetId === 0 ? 'posts' : 'more posts'} of ${peer.username}`);
  if (readings === Number(process.env.PAUSE_READ)) {
    console.log('TG HELD');
    throw RPCMessageToError({ errorMessage: 'FLOOD_WAIT_0', errorCode: 420 }, {});
  }
  const holds = readings === Number(process.env.HOLD_READ);
  if (holds && offsetId === NEWEST - limit + 1) await held();
  const newest = offsetId === 0 ? NEWEST : offsetId - 1;
  const count = holds ? NEWEST : TEXTS.length;
  const messages = Array.from({ length: Math.min(count, limit) }, (_, i) => {
    const age = NEWEST - newest + i;
    return { id: newest - i, date: Math.floor(Date.now() / 1000) - 60 * (age + 1), message: TEXTS[age % TEXTS.length], views: 1000 };
  });
  return { className: 'messages.ChannelMessages', count, messages };
}

let joined = false;
const methods: Record<string, (...args: any[]) => unknown> = {
  async connect(this: any) {
    // The library loads the session when it connects; without that, what it saves afterwards is empty.
    await this.session.load();
    console.log('TG CONNECT');
    connected = true;
    return true;
  },
  async disconnect() {
    console.log('TG DISCONNECT');
    if (!slow) connected = false;
    leave();
    if (slow) await new Promise((resolve) => setTimeout(resolve, 1500));
    connected = false;
  },
  getMe: async () => ({ id: 1, username: 'owner_of_the_app', firstName: 'Owner' }),
  async invoke(request: any) {
    if (request.className === 'messages.GetHistory') return posts(request);
    asked(request.className);
    if (request.className === 'contacts.ResolveUsername') {
      const found = channel(request.username);
      return { peer: { channelId: found.id }, chats: [found] };
    }
    if (request.className === 'contacts.Search') {
      if (request.q !== process.env.HOLD_SEARCH) return never();
      await held();
      return { chats: [] };
    }
    if (request.className === 'channels.GetFullChannel') return { fullChat: {} };
    if (request.className === 'channels.JoinChannel') joined = true;
    if (request.className === 'channels.GetChannelRecommendations' && request.channel.username === process.env.HOLD_JOIN && !joined) {
      await held();
      throw Object.assign(new Error('CHANNEL_PRIVATE'), { errorMessage: 'CHANNEL_PRIVATE' });
    }
    return { chats: [] };
  },
};
for (const [name, value] of Object.entries(methods)) Object.defineProperty(TelegramClient.prototype, name, { value, configurable: true, writable: true });
Object.defineProperty(TelegramClient.prototype, 'connected', { get: () => connected, configurable: true });

await logInToFake();
