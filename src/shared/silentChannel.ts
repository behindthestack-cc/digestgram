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

/** The calendar day of a moment on the reader's clock, counted so that two of them can be subtracted. */
const calendarDay = (at: Date) => Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) / 86_400_000;

/** How the pages say when a channel last posted. `now` is in unix seconds, like the post. */
export function lastPostWords(lastPost: LastPost, silent: boolean, now: number): string {
  if (lastPost === null) return 'last post not known';
  if (lastPost === 'none') return 'no posts';
  const then = new Date(lastPost * 1000);
  const today = new Date(now * 1000);
  if (silent) {
    const month = then.toLocaleDateString('en-GB', { month: 'long' });
    return then.getFullYear() === today.getFullYear() ? `silent since ${then.getDate()} ${month}` : `silent since ${month} ${then.getFullYear()}`;
  }
  // A clock that runs behind Telegram's would otherwise count a fresh post as one of the future.
  const days = Math.max(0, calendarDay(today) - calendarDay(then));
  if (days === 0) return 'last post today';
  return days === 1 ? 'last post yesterday' : `last post ${days} days ago`;
}
