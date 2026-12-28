/** Stands in for src/server/telegram.ts in a server process; see preloadFakeRun.ts. */
import { stopIn } from './fakeStop.js';

export * from '../../src/server/telegram.js';

const channel = (tgId: string, username: string) => ({
  tgId, username, title: username, participants: 1000, verified: false, about: 'invented', entity: { id: tgId },
});

export const status = async () => ({ hasCredentials: true, authorized: true, user: null, pendingAuth: false });
export const resolveChannel = async (username: string) => channel('1', username.replace(/^@/, ''));
export const describeChannel = async <T>(found: T) => found;
export const similarChannels = async () => {
  await stopIn('walk');
  return [];
};
export const fetchPosts = async (of: { tgId: string }) =>
  [1, 2, 3].map((msgId) => ({
    channelTgId: of.tgId,
    msgId,
    date: Math.floor(Date.now() / 1000) - msgId * 60,
    text: ['The harbour wall was repaired with granite blocks on Monday.', 'Mussel beds below the lighthouse have doubled since spring.', 'A new tide gauge now reports the water level every ten minutes.'][msgId - 1]!,
    views: 1000,
    forwards: 0,
    isForward: false,
    hasMedia: false,
    links: [],
  }));
/** `DISCONNECT` asks for a Telegram that `never` answers when it is left, one that is `slow` to, or one that `fails` then. */
export const disconnect = async () => {
  if (!process.env.DISCONNECT) return;
  console.log('DISCONNECTING');
  if (process.env.DISCONNECT === 'fails') throw new Error('no connection to leave');
  if (process.env.DISCONNECT === 'never') await new Promise(() => {});
  await new Promise((resolve) => setTimeout(resolve, 1000));
  console.log('DISCONNECTED');
};
