// What a comment set was asked for and why a post of it has no comments, as its page and its export
// say it.

import type { CommentPostView, CommentSettings, CommentWay } from './comments.js';
import { formatNumber } from './format.js';
import { countWords } from './words.js';

export const WAY: Record<CommentWay, { asked: string; short: string }> = {
  spread: { asked: 'Groups of comments spread evenly, by number and not by time, from the first to the last', short: 'Spread' },
  newest: { asked: 'The newest comments', short: 'The newest' },
  most: { asked: 'The most reactions or replies', short: 'The most reactions or replies' },
};

export const perPost = (s: CommentSettings) => `at most ${formatNumber(s.perPost)} per post${s.share ? `, no more than ${s.share} % of its comments` : ''}`;

/** What was asked for, in one sentence. */
export function askedWords(s: CommentSettings): string {
  const from =
    s.posts === 'all' ? 'every kept post' : s.posts === 'most' ? `the ${countWords(s.most, 'post')} with the most comments` : countWords(s.marked, 'marked post');
  return `${WAY[s.choose].asked}, ${perPost(s)}${s.share ? ',' : ''} and ${formatNumber(s.total)} in all, from ${from}.`;
}

/** Why a post has no comments here, or fewer than were asked for; null where its counts say it all. */
export function stateWords({ state, why, read }: Pick<CommentPostView, 'state' | 'why' | 'read'>, running: boolean): string | null {
  switch (state) {
    case 'read':
      return null;
    case 'partly':
      if (why === 'total_limit') return 'Only partly read';
      // Only a ranking leaves nothing: one of a part would mislead.
      return read === 0 ? 'Nothing kept: the fetch ended before its comments could be compared' : 'Partly read: the fetch ended first';
    case 'reading':
      return 'Being read';
    case 'not_reached':
      return running ? null : 'Not reached';
    case 'left_out':
      return 'Left out';
    case 'none':
      return 'No comments';
    case 'closed':
      return 'Closed or deleted since the walk';
    case 'private':
      return 'The group can’t be read without joining it';
    case 'channel_gone':
      return 'The channel can’t be found by its public name';
    case 'no_number':
      return 'Telegram gave no number of comments';
    case 'error':
      return 'Telegram didn’t give its comments';
  }
}
