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
  /** In unix seconds. */
  readAt: number;
  /** Null where nobody recorded it. */
  reach: Reach | null;
  /** The lowest message number this walk stored; undefined when it stored none. */
  oldest: number | undefined;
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

/** Null when the walk covered the post, else why it couldn't have seen it. */
function missedBy(walk: WalkCoverage, reading: ChannelReading, post: Dated): Reason | null {
  if (post.date > 0 && walk.since !== null && post.date < walk.since) return 'window';
  if (post.date > reading.readAt) return 'unknown';
  const reachedIt = reading.oldest !== undefined && post.msgId >= reading.oldest;
  if (reading.reach === 'whole' || reachedIt) return null;
  if (reading.reach === 'cut') return 'limit';
  return reading.oldest === undefined ? 'unknown' : 'older';
}

/** Which reason is told where several walks of one channel all missed a post. */
const FIRST: Reason[] = ['limit', 'older', 'unknown', 'window'];

/** Whether any of the walks of a side read the post's channel. */
export const readBy = (walks: WalkCoverage[], channel: string): boolean => walks.some((w) => w.channels.has(channel));

/** Null when one of the walks that read the channel covered the post. */
export function missed(walks: WalkCoverage[], post: Dated): Reason | null {
  const reasons = new Set<Reason>();
  for (const walk of walks) {
    const reading = walk.channels.get(post.channel);
    if (!reading) continue;
    const why = missedBy(walk, reading, post);
    if (why === null) return null;
    reasons.add(why);
  }
  return FIRST.find((r) => reasons.has(r)) ?? 'channel_once';
}

/**
 * The latest moment at which a walk that covered the channel's posts for sure read it; null when none
 * did: a reading that kept no post covers something only where it recorded that it got to the end.
 */
export function coveredUpTo(walks: WalkCoverage[], channel: string): number | null {
  let latest: number | null = null;
  for (const walk of walks) {
    const reading = walk.channels.get(channel);
    if (reading?.reach === 'whole') latest = Math.max(latest ?? 0, reading.readAt);
  }
  return latest;
}
