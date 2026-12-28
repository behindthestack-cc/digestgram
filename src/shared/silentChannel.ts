/** Which channels are silent, by when they last posted (#59). */

/** When a channel last posted, in unix seconds. 'none': it has no post. null: not known. */
export type LastPost = number | 'none' | null;

/** A channel is never silent with a post this close to the window's end, however short the window. */
const SILENT_AFTER_SECONDS = 7 * 86400;

/** Whether a channel is silent for the window from `startUnix` to `endUnix`. One that is not known isn't. */
export function isSilent(lastPost: LastPost, startUnix: number, endUnix: number): boolean {
  if (lastPost === null) return false;
  return lastPost === 'none' || lastPost < Math.min(startUnix, endUnix - SILENT_AFTER_SECONDS);
}

/**
 * The last post of a channel, from a reading of its newest posts. Without a post it is 'none' only
 * where the reading reached the channel's first one: a cut one may hold nothing but service messages.
 */
export function lastPostOf(posts: { date: number }[] & { reach?: 'whole' | 'cut' }): LastPost {
  // A deleted message can come back as a post with the date 0.
  const newest = Math.max(0, ...posts.map((p) => p.date));
  if (newest > 0) return newest;
  return posts.reach === 'whole' ? 'none' : null;
}

/** The channels the planner's questions rest on: those that aren't silent, or all of them if all are. */
export function channelsForQuestions<T extends { silent: boolean }>(channels: T[]): T[] {
  const active = channels.filter((c) => !c.silent);
  return active.length ? active : channels;
}
