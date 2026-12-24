// How the comments and the state of their posts are said.

import { countWords } from '../../shared/words';
import { formatNumber } from '../ui';
import type { CommentEstimate, CommentPostView, CommentSettings, CommentWay, CommentWho } from '../../shared/comments';

export function whoWords(who: CommentWho, within = false): string {
  if (who.kind === 'commenter') return `Commenter ${who.number}`;
  const words = { channel: 'the channel', admin: 'an anonymous admin', bot: 'a bot' }[who.kind];
  return within ? words : words[0]!.toUpperCase() + words.slice(1);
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

const WAY: Record<CommentWay, { asked: string; short: string }> = {
  spread: { asked: 'Groups of comments spread evenly, by number and not by time, from the first to the last', short: 'Spread' },
  newest: { asked: 'The newest comments', short: 'The newest' },
  most: { asked: 'The most reactions or replies', short: 'The most reactions or replies' },
};

const perPost = (s: CommentSettings) => `at most ${formatNumber(s.perPost)} per post${s.share ? `, no more than ${s.share} % of its comments` : ''}`;

/** What was asked for, in one sentence. */
export function askedWords(s: CommentSettings): string {
  const from =
    s.posts === 'all' ? 'every kept post' : s.posts === 'most' ? `the ${countWords(s.most, 'post')} with the most comments` : countWords(s.marked, 'marked post');
  return `${WAY[s.choose].asked}, ${perPost(s)}${s.share ? ',' : ''} and ${formatNumber(s.total)} in all, from ${from}.`;
}

/** What tells one set of a selection from another. */
export const madeWords = (s: CommentSettings) => `${WAY[s.choose].short}, ${perPost(s)}`;

function timeWords(seconds: number): string {
  if (seconds < 60) return 'less than a minute';
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `about ${countWords(minutes, 'minute')}`;
  return `about ${countWords(hours, 'hour')}${rest ? ` ${countWords(rest, 'minute')}` : ''}`;
}

export function estimateWords(e: CommentEstimate): string {
  const time = timeWords(e.seconds);
  const sentence = `${e.atMost && e.seconds >= 60 ? `At most ${time}` : time[0]!.toUpperCase() + time.slice(1)} for ${countWords(e.posts, 'post')}: ${e.atMost ? 'up to ' : ''}${countWords(e.comments, 'comment')}, ${countWords(e.requests, 'request')} to Telegram.`;
  return e.atMost ? `${sentence} Posts without a stored number of comments are asked for it first.` : sentence;
}
