// How the comments and the state of their posts are said.

import { countWords } from '../../shared/words';
import { formatNumber } from '../ui';
import type { CommentPostView, CommentSettings, CommentWho } from '../../shared/comments';

export function whoWords(who: CommentWho): string {
  if (who.kind === 'commenter') return `Commenter ${who.number}`;
  return { channel: 'The channel', admin: 'An anonymous admin', bot: 'A bot' }[who.kind];
}

/** Why a post has no comments here, or fewer than were asked for; null where its counts say it all. */
export function stateWords({ state, why }: Pick<CommentPostView, 'state' | 'why'>, running: boolean): string | null {
  switch (state) {
    case 'read':
      return null;
    case 'partly':
      return why === 'total_limit' ? 'Partly read: the limit for the whole fetch was reached' : 'Partly read: the fetch ended first';
    case 'reading':
      return 'Being read';
    case 'not_reached':
      return running ? 'Not read yet' : 'Not reached';
    case 'left_out':
      return 'Left out: the limit for the whole fetch was reached';
    case 'none':
      return 'No comments';
    case 'closed':
      return 'Closed or deleted since the walk';
    case 'private':
      return 'The group can’t be read without joining it';
    case 'channel_gone':
      return 'The channel isn’t found under its name any more';
    case 'no_number':
      return 'Telegram gave no number of comments';
    case 'error':
      return 'Telegram didn’t give its comments';
  }
}

/** What was asked for, in one sentence. */
export function askedWords(s: CommentSettings): string {
  const from =
    s.posts === 'all' ? 'every kept post' : s.posts === 'most' ? `the ${countWords(s.most, 'post')} with the most comments` : countWords(s.marked, 'marked post');
  return `The newest comments, at most ${formatNumber(s.perPost)} per post and ${formatNumber(s.total)} in all, from ${from}.`;
}
