// How the comments and the state of their posts are said.

import { countWords } from '../../shared/words';
import { formatNumber, formatUsd } from '../ui';
import { MIN_SIDES, type LeftWhy } from '../../shared/commentFind';
import { MIN_FOR_SHARE, type Reaction, type ReactionPart, type Stance } from '../../shared/commentNumbers';
import type { CommentEstimate, CommentPostView, CommentSettings, CommentWay, CommentWho, SHOWN_BY, ShownBy } from '../../shared/comments';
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

/** What stands between a question of the user and its answer: no colon after a question mark. */
export const beforeAnswer = (words: string) => (/[?؟!.:…]$/.test(words) ? ' ' : ': ');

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

/** A fact beside the numbers: few accounts wrote much of these comments. */
export function accountsWords({ accounts, wrote, of }: { accounts: number; wrote: number; of: number }): string {
  return `${countWords(accounts, 'account')} wrote ${formatNumber(wrote)} of ${countWords(of, 'comment')}`;
}

/** "31, 12 and 9". */
export const listWords = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : (items[0] ?? ''));

/** Why posts are left out of a filter or a sorting, such as "1 with under 20 judged comments". */
export function leftWords(left: { why: LeftWhy }[]): string {
  const count = (why: LeftWhy) => left.filter((l) => l.why === why).length;
  return [
    count('judged') ? `${formatNumber(count('judged'))} with under ${MIN_FOR_SHARE} judged comments` : '',
    count('sides') ? `${formatNumber(count('sides'))} with fewer than ${MIN_SIDES} comments for or against` : '',
    count('answers') ? `${formatNumber(count('answers'))} with under ${MIN_FOR_SHARE} answers to your question` : '',
  ]
    .filter(Boolean)
    .join(', ');
}

/** The cost of asking Jev; it is a rough figure in every case. */
export const costWords = (usd: number): string => (usd < 0.01 ? 'under $0.01' : `about ${formatUsd(usd)}`);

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

/** How much of a post is here, and for "most reactions" from how many it was chosen. */
export function countsWords({ read, total, pool, whole }: Pick<CommentPostView, 'read' | 'total' | 'pool' | 'whole'>): string | null {
  if (read === 0) return null;
  if (pool !== null && total !== null && !whole) return `${countWords(read, 'comment')}, chosen from the first ${formatNumber(pool)} of ${formatNumber(total)}`;
  return total !== null && total > read ? `${formatNumber(read)} of ${countWords(total, 'comment')}` : countWords(read, 'comment');
}

/** What the numbers of a post's reaction rest on: how many comments, of how many, and how they were chosen. */
export function restsOnWords({ read, total, pool, whole }: Pick<CommentPostView, 'read' | 'total' | 'pool' | 'whole'>, judged: number, way: CommentWay): string {
  const all = total ?? read;
  if (way === 'most' && pool !== null && !whole) {
    return `From ${countWords(judged, 'comment')} with the most reactions or replies among the first ${formatNumber(pool)} of ${formatNumber(all)}`;
  }
  const chosen = { spread: ', spread from the first to the last', newest: ', the newest', most: ', those with the most reactions or replies' }[way];
  return `From ${formatNumber(judged)} of ${countWords(all, 'comment')}${read < all ? chosen : ''}`;
}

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
  const noName = e.unnamed
    ? `${e.unnamed === 1 ? 'The channel' : 'The channels'} of ${countWords(e.unnamed, 'post')} ${e.unnamed === 1 ? 'has' : 'have'} no public name, so ${e.unnamed === 1 ? 'its' : 'their'} comments can’t be read.`
    : '';
  // Where nothing would be read, a time and a number of requests say nothing; why does.
  if (e.comments === 0 && !e.atMost) return `There is nothing to read: ${noName ? noName[0]!.toLowerCase() + noName.slice(1) : 'none of these posts has a comment.'}`;
  const time = timeWords(e.seconds);
  const sentence = `${e.atMost && e.seconds >= 60 ? `At most ${time}` : time[0]!.toUpperCase() + time.slice(1)} for ${countWords(e.posts, 'post')}: ${e.atMost ? 'up to ' : ''}${countWords(e.comments, 'comment')}, ${countWords(e.requests, 'request')} to Telegram.`;
  return [sentence, e.atMost ? 'Posts without a stored number of comments are asked for it first.' : '', noName].filter(Boolean).join(' ');
}
