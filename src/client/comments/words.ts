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
export function stateWords({ state, why }: Pick<CommentPostView, 'state' | 'why'>, running: boolean): string | null {
  switch (state) {
    case 'read':
      return null;
    case 'partly':
      return why === 'total_limit' ? 'Only partly read' : 'Partly read: the fetch ended first';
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
  spread: { asked: 'Spread evenly by number (not by time) from the first to the last comment', short: 'Spread' },
  newest: { asked: 'The newest comments', short: 'The newest' },
  most: { asked: 'The most reactions or replies', short: 'The most reactions or replies' },
};

const perPost = (s: CommentSettings, of: string) => `at most ${formatNumber(s.perPost)}${s.share ? ` or ${s.share} %${of}` : ''} per post`;

/** What was asked for, in one sentence. */
export function askedWords(s: CommentSettings): string {
  const from =
    s.posts === 'all' ? 'every kept post' : s.posts === 'most' ? `the ${countWords(s.most, 'post')} with the most comments` : countWords(s.marked, 'marked post');
  return `${WAY[s.choose].asked}, ${perPost(s, ' of a post’s comments')} and ${formatNumber(s.total)} in all, from ${from}.`;
}

/** What tells one set of a selection from another. */
export const madeWords = (s: CommentSettings) => `${WAY[s.choose].short}, ${perPost(s, '')}`;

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
  const sentence = `${e.atMost ? `At most ${time}` : time[0]!.toUpperCase() + time.slice(1)} for ${countWords(e.posts, 'post')}: ${e.atMost ? 'up to ' : ''}${countWords(e.comments, 'comment')}, ${countWords(e.requests, 'request')} to Telegram.`;
  return e.atMost ? `${sentence} Posts without a stored number of comments are asked for it first.` : sentence;
}
