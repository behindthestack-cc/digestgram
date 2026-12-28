/**
 * An invented Telegram at the library's client, in a server process under the real src/server/telegram.ts;
 * see preloadFakeRun.ts. It prints what it is asked (`TG ASKED …`) and when it is connected to and left.
 * With "TG HELD" it says that a request waits for the server to leave. It is left as `LIBRARY` says:
 * `at-once`, and a request that waits then breaks off, or `slow`ly, and all requests are still answered
 * meanwhile. The library does neither: it leaves a waiting request without an answer and refuses new ones
 * at once, which would hide what the app still asks (telegramStop.test.ts has the library itself).
 * `HOLD_READ` holds that reading of posts, counted from 1; `HOLD_JOIN` the similar channels of that
 * channel, which then has to be joined; `HOLD_SEARCH` the channel search for that word. Any other
 * channel search is never answered.
 */
import { createRequire } from 'node:module';
import { logInToFake } from './fakeLogin.js';

const require = createRequire(import.meta.url);
/* eslint-disable @typescript-eslint/no-explicit-any */
const { TelegramClient } = require('telegram') as any;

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
const TEXTS = [
  'The harbour wall was repaired with granite blocks on Monday.',
  'Mussel beds below the lighthouse have doubled since spring.',
  'A new tide gauge now reports the water level every ten minutes.',
];

async function* posts(name: string) {
  const reading = ++readings;
  asked(`posts of ${name}`);
  const holds = reading === Number(process.env.HOLD_READ);
  for (const [i, message] of TEXTS.entries()) {
    // The second block waits for the server to leave, and the library asks for the third by itself.
    if (holds && i === 1) await held();
    if (holds && i === 2) asked(`more posts of ${name}`);
    yield { id: 3 - i, date: Math.floor(Date.now() / 1000) - 60 * (i + 1), message, views: 1000 };
  }
}

let joined = false;
const methods: Record<string, (...args: any[]) => unknown> = {
  async connect(this: any) {
    // The library loads the session when it connects; without that, what it saves afterwards is empty.
    await this.session.load();
    console.log('TG CONNECT');
    connected = true;
  },
  async disconnect() {
    console.log('TG DISCONNECT');
    if (!slow) connected = false;
    leave();
    if (slow) await new Promise((resolve) => setTimeout(resolve, 1500));
    connected = false;
  },
  checkAuthorization: async () => true,
  getMe: async () => ({ id: 1, username: 'owner_of_the_app', firstName: 'Owner' }),
  async getEntity(username: string) {
    asked('contacts.ResolveUsername');
    return channel(username);
  },
  iterMessages: (entity: { username: string }) => posts(entity.username),
  async invoke(request: any) {
    asked(request.className);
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
