import * as tg from '../telegram.js';
import type { TelegramPort } from './walk.js';

/**
 * The walk's Telegram port over the MTProto client. It calls the Telegram module's
 * functions through the module at call time, and adds no pacing, retries or join logic.
 */
export const mtprotoTelegram: TelegramPort = {
  resolveSeed: async (username) => tg.describeChannel(await tg.resolveChannel(username)),
  readPosts: (channel, opts) => tg.fetchPosts(channel, opts),
  similarChannels: (channel, limit, opts) => tg.similarChannels(channel, limit, opts),
};
