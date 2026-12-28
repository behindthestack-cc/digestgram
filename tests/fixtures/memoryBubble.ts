import type { NewPost } from '../../src/server/db.js';
import type { TelegramPort } from '../../src/server/pipeline/walk.js';
import type { TgChannel } from '../../src/server/telegram.js';

/**
 * An in-memory bubble: the walk's Telegram port over a small set of channels, for tests.
 * It needs no Telegram login and mocks no module. Every port call is recorded, in order.
 */

export interface MemoryChannel {
  /** Public username. Defaults to the channel key; `null` makes a channel without one. */
  username?: string | null;
  title?: string;
  /** Post texts, newest first. Defaults to no posts. */
  posts?: string[];
  /** Channel keys of this channel's similar channels, in the order Telegram answers. */
  similar?: string[];
  /** Reading this channel's posts throws. */
  readFails?: boolean;
  /** Requesting this channel's similar channels throws. */
  similarFails?: boolean;
  /**
   * Telegram wants a membership for this channel's similar channels, and this is what becomes of the
   * request to join: `asked` and `unknown` refuse the channel. `failsAfter` is a join whose second
   * request fails.
   */
  needsJoin?: 'joined' | 'asked' | 'unknown' | 'failsAfter';
}

/** The channels: channel key -> channel. The key is also the channel's `tgId`. */
export type MemoryBubbleChannels = Record<string, MemoryChannel>;

export type PortCall =
  | { call: 'resolveSeed'; username: string }
  | { call: 'readPosts'; channel: string; limit: number; sinceUnix: number }
  | { call: 'similarChannels'; channel: string; limit: number };

export interface MemoryBubble extends TelegramPort {
  /** Every port call so far, in order, with its arguments. */
  readonly calls: PortCall[];
  /** Called after each call is recorded and before it answers; may throw to fail the call. */
  onCall?: (call: PortCall) => void;
}

const POST_DATE = 1_700_000_000;

export function createMemoryBubble(channels: MemoryBubbleChannels): MemoryBubble {
  for (const [key, spec] of Object.entries(channels)) {
    for (const other of spec.similar ?? []) {
      if (!channels[other]) throw new Error(`Channel ${key} lists unknown similar channel ${other}`);
    }
  }
  const channelOf = (key: string): TgChannel => {
    const spec = channels[key];
    if (!spec) throw new Error(`Unknown channel ${key}`);
    return {
      tgId: key,
      username: spec.username === undefined ? key : spec.username,
      title: spec.title ?? key.toUpperCase(),
      participants: 1000,
      verified: false,
      about: `${key} about`,
      entity: { id: key },
    };
  };
  const keyOf = (channel: TgChannel): string => channel.tgId;

  const bubble: MemoryBubble = {
    calls: [],
    async resolveSeed(username) {
      const call: PortCall = { call: 'resolveSeed', username };
      bubble.calls.push(call);
      bubble.onCall?.(call);
      const key = Object.keys(channels).find((k) => channelOf(k).username === username);
      if (!key) throw new Error(`Cannot resolve @${username}`);
      return channelOf(key);
    },
    async readPosts(channel, { limit, sinceUnix }) {
      const call: PortCall = { call: 'readPosts', channel: keyOf(channel), limit, sinceUnix };
      bubble.calls.push(call);
      bubble.onCall?.(call);
      const spec = channels[keyOf(channel)];
      if (spec?.readFails) throw new Error(`Cannot read ${keyOf(channel)}`);
      return (spec?.posts ?? []).slice(0, limit).map(
        (text, i): NewPost => ({
          channelTgId: keyOf(channel),
          msgId: i + 1,
          date: POST_DATE - i,
          text,
          views: 1000,
          forwards: 0,
          isForward: false,
          hasMedia: false,
          links: [],
        }),
      );
    },
    async similarChannels(channel, limit, opts) {
      const call: PortCall = { call: 'similarChannels', channel: keyOf(channel), limit };
      bubble.calls.push(call);
      bubble.onCall?.(call);
      const spec = channels[keyOf(channel)];
      if (spec?.similarFails) throw new Error(`Cannot list similar channels of ${keyOf(channel)}`);
      if (spec?.needsJoin) {
        if (!opts?.mayJoin) throw new Error('join cap reached');
        opts.onJoined(spec.needsJoin === 'failsAfter' ? 'joined' : spec.needsJoin);
        if (spec.needsJoin !== 'joined') throw new Error(`Refused ${keyOf(channel)}`);
      }
      return (spec?.similar ?? []).slice(0, limit).map(channelOf);
    },
  };
  return bubble;
}
