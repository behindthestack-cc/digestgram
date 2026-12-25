// What a reading covers (#163): for each walk and channel, from the window's start to when the
// channel was read, but only as far back as it really read.

import type { ChannelRecord } from '../../shared/types.js';
import type { Reason } from '../../shared/changes.js';
import type { Reach } from '../telegram.js';

/** The states that say the posts of a channel were read. */
const READ = new Set<ChannelRecord['status']>(['fetched', 'expanded', 'gated_out']);

export const wasRead = (status: ChannelRecord['status'] | undefined): boolean => status !== undefined && READ.has(status);

/** What one walk read of one channel. */
export interface ChannelReading {
  /** In unix seconds: when the reading of the channel began, or, where nobody recorded that, when the walk ended. */
  readAt: number;
  /** Null where nobody recorded it. */
  reach: Reach | null;
  /** The lowest and highest message number this walk stored; undefined when it stored none. */
  span: { oldest: number; newest: number } | undefined;
}

export interface WalkCoverage {
  /** The start of the window in unix seconds; null where nobody knows it. */
  since: number | null;
  /** Only the channels whose posts were read. */
  channels: Map<string, ChannelReading>;
}

export interface Dated {
  channel: string;
  msgId: number;
  date: number;
}

/** One walk's reading of the post's channel. */
interface Look {
  since: number | null;
  reading: ChannelReading;
}

const looksAt = (walks: WalkCoverage[], channel: string): Look[] =>
  walks.flatMap(({ since, channels }) => {
    const reading = channels.get(channel);
    return reading ? [{ since, reading }] : [];
  });

/**
 * Whether the post is younger than the reading. Its date alone doesn't say so where nobody recorded
 * when the channel was read, and its number alone can't tell it from one that Telegram held back.
 */
function publishedAfter({ reading: { readAt, reach, span } }: Look, post: Dated): boolean {
  if (reach === null) return span !== undefined && post.msgId > span.newest;
  // Telegram gives whole seconds.
  return post.date >= Math.floor(readAt) && (span === undefined || post.msgId > span.newest);
}

/** Null when the reading covered the post, else why it couldn't have seen it. */
function missedBy({ since, reading: { readAt, reach, span } }: Look, post: Dated): Reason | null {
  if (since !== null && post.date < since) return 'window';
  if (reach !== null && post.date > readAt) return 'window';
  if (reach === 'whole' || (span && post.msgId >= span.oldest)) return null;
  if (reach === 'cut') return 'limit';
  return span ? 'older' : 'unknown';
}

/** Which reason is told where several walks of one channel all missed a post. */
const FIRST: Reason[] = ['limit', 'older', 'unknown', 'window'];

/** Null when one of the readings covered the post. */
function missed(looks: Look[], post: Dated): Reason | null {
  const reasons = looks.map((look) => missedBy(look, post));
  return reasons.includes(null) ? null : FIRST.find((r) => reasons.includes(r))!;
}

/** Of a post that only the later collection has: null when it was published after every earlier reading of its channel. */
export function whyNotNew(earlier: WalkCoverage[], post: Dated): Reason | null {
  const looks = looksAt(earlier, post.channel);
  if (looks.length === 0) return 'channel_once';
  const before = looks.filter((look) => !publishedAfter(look, post));
  return before.length === 0 ? null : (missed(before, post) ?? 'not_returned');
}

/** Of a post that only the earlier collection has: null when a later reading covered it. */
export function whyNotGone(later: WalkCoverage[], post: Dated): Reason | null {
  const looks = looksAt(later, post.channel);
  return looks.length === 0 ? 'channel_once' : missed(looks, post);
}
