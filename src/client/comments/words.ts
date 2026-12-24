// How the comments and the state of their posts are said.

import { countWords } from '../../shared/words';
import { formatNumber, formatUsd } from '../ui';
import type { Reaction, ReactionPart, Stance } from '../../shared/commentNumbers';
import type { CommentPostView, CommentSettings, CommentWho, SHOWN_BY, ShownBy } from '../../shared/comments';
import type { SetQuestion } from '../../shared/commentQuestions';

export function whoWords(who: CommentWho, within = false): string {
  if (who.kind === 'commenter') return `Commenter ${who.number}`;
  const words = { channel: 'the channel', admin: 'an anonymous admin', bot: 'a bot' }[who.kind];
  return within ? words : words[0]!.toUpperCase() + words.slice(1);
}

/** One number of a post's reaction: a percentage, or the count where there are too few. */
export function partWords({ key, count, percent }: ReactionPart): string {
  if (percent !== null) return `${percent === 0 && count > 0 ? 'under 1' : percent}% ${key === 'unrelated' ? 'take no side' : key}`;
  if (key === 'hostile' && count === 0) return 'none hostile';
  if (key === 'unrelated') return `${formatNumber(count)} ${count === 1 ? 'takes' : 'take'} no side`;
  const word = key === 'support' ? (count === 1 ? 'supports' : 'support') : key === 'oppose' ? (count === 1 ? 'opposes' : 'oppose') : key;
  return `${formatNumber(count)} ${word}`;
}

export const STANCE_WORDS: Record<Stance | 'unsure', string> = {
  support: 'Supports the post',
  oppose: 'Opposes the post',
  mixed: 'Supports and opposes the post',
  unrelated: 'Takes no side',
  unsure: 'Stance unsure',
};

const SHOWN_WORDS: Record<(typeof SHOWN_BY)[number], string> = {
  support: 'Comments that support the post',
  oppose: 'Comments that oppose the post',
  mixed: 'Comments that both support and oppose the post',
  unrelated: 'Comments that take no side on the post: about something else, only asking or informing, or unclear',
  unsure: 'Comments whose stance Jev wasn’t sure of; select “Stance unsure” to see what it leaned to',
  hostile: 'Hostile or hateful comments',
  without: 'Comments without an answer',
};

/** The user's words within a sentence, kept from turning its direction. */
const quoted = (words: string) => `“\u2068${words}\u2069”`;

/** The heading of the comments behind a number. */
export function shownWords(shown: ShownBy, questions: SetQuestion[]): string {
  if (!shown.startsWith('q:')) return SHOWN_WORDS[shown as (typeof SHOWN_BY)[number]];
  const [, id, key] = shown.split(':');
  const question = questions.find((q) => q.id === id);
  if (!question) return 'Comments';
  if (key === 'without') return `Comments without an answer to ${quoted(question.words)}`;
  return `Comments answered ${quoted(question.values.find((v) => v.key === key)?.words ?? key!)} to ${quoted(question.words)}`;
}

/** The comments of a post that Jev is never asked about, such as "2 without text"; '' when there are none. */
export function notAskedWords({ noText, channel, admin, bot }: Reaction): string {
  return [
    noText ? `${formatNumber(noText)} without text` : '',
    channel ? `${formatNumber(channel)} by the channel` : '',
    admin ? `${formatNumber(admin)} by an anonymous admin` : '',
    bot ? `${formatNumber(bot)} by bots` : '',
  ]
    .filter(Boolean)
    .join(', ');
}

/** The cost of asking Jev; it is a rough figure in every case. */
export const costWords = (usd: number): string => (usd < 0.01 ? 'under $0.01' : `about ${formatUsd(usd)}`);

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

/** What was asked for, in one sentence. */
export function askedWords(s: CommentSettings): string {
  const from =
    s.posts === 'all' ? 'every kept post' : s.posts === 'most' ? `the ${countWords(s.most, 'post')} with the most comments` : countWords(s.marked, 'marked post');
  return `The newest comments, at most ${formatNumber(s.perPost)} per post and ${formatNumber(s.total)} in all, from ${from}.`;
}
