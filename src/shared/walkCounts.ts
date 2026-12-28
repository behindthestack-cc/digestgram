// What the walk's number of kept posts in a channel says, on the page of a run and of a collection.

import type { ChannelRecord } from './types.js';

const NOT_READ: ChannelRecord['status'][] = ['queued', 'failed', 'skipped'];

/** How the walk stands: of a run its status, of a collection its state. */
export type WalkState = 'going' | 'ended' | 'done';

/**
 * `counted` where the channel's number of posts Jev kept is true, also when it is 0. A channel that was
 * read but never judged has no score, so its number was never set, unless there was nothing to ask about.
 */
export function walkCount(
  c: Pick<ChannelRecord, 'status' | 'score'> & { stats: Pick<ChannelRecord['stats'], 'postsAfterPrefilter'> },
  walk: WalkState,
): 'counted' | 'not read' | 'not counted' | 'not counted yet' {
  if (NOT_READ.includes(c.status)) return 'not read';
  if (walk === 'done' || c.status !== 'fetched' || c.score !== null || c.stats.postsAfterPrefilter === 0) return 'counted';
  return walk === 'going' ? 'not counted yet' : 'not counted';
}
