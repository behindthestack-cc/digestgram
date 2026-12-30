// What a question or a digest says of its scope check (#148): in the method note and above the result.

import { formatNumber } from './format.js';
import { priceWords, spentAnything, type Spent } from './subscription.js';
import { utcTime } from './snapshotWords.js';
import { numbersSentence, rareSentence, readingSentence, resultSentence, wideSentence, ABOUT_ALL_POSTS } from './scopeCheckWords.js';
import type { CheckNote, LinkedCheck } from './linkedCheck.js';
import { judgedWords } from './scopeJudgeWords.js';
import type { GroupView, ScopeLimits } from './scopeCheck.js';

export const NOTE_HEADING = { question: 'Does the question fit the selection', criteria: 'Did the filter keep what its criteria ask for' };
const NO_VERSION = 'No check was made: the version of the app that made this result didn’t have one.';
const STILL_RUNNING = 'The check was still running when this was exported.';

/** What the check found, as sentences; empty unless it is done. */
export function foundSentences({ status, about, measurement: m, toRead }: CheckNote): string[] {
  if (status !== 'done') return [];
  return [resultSentence(m, about), toRead ? `${toReadWords(toRead).join('')}.` : null, numbersSentence(m), wideSentence(m), rareSentence(m)].filter((s): s is string => Boolean(s));
}

/** Where a check can’t tell, what it has all the same: the posts to read, and where they are, which a page makes a link. */
export const toReadWords = (posts: number): [string, string] =>
  posts === 1 ? ['1 left-out post looks as if it matters; ', 'read it on the check’s page'] : [`${formatNumber(posts)} left-out posts look as if they matter; `, 'read them on the check’s page'];

const ofPosts = ({ answered, posts }: GroupView, what: string): string =>
  `${posts === 0 ? 'none' : answered === posts ? `all ${formatNumber(posts)}` : `${formatNumber(answered)} of ${formatNumber(posts)}`} ${posts === 0 ? 'of the ' : ''}${what} posts`;

const judgedSentence = ({ about, measurement: { selected, leftOut }, model }: CheckNote): string =>
  `${model} judged ${ofPosts(selected, 'selected')} and ${ofPosts(leftOut, 'left-out')}${about === 'criteria' ? ' when the selection was made' : ''}.`;

const percent = (share: number): string => `${Math.round(share * 1000) / 10}%`;
const bordersSentence = ({ fitsShare, mayMissShare, tooLittle }: ScopeLimits): string =>
  `A selection with ${percent(fitsShare)} or more of the posts that matter counts as good, and one with ${percent(mayMissShare)} or more may miss some; a collection with fewer than ${formatNumber(tooLittle)} of them has too little.`;

export const costSentence = ({ costUsd, subscriptionTokens }: Spent): string => `The check cost ${priceWords(costUsd, subscriptionTokens)}.`;
/** What a check without a result was paid; nothing when nothing was. */
const paid = (check: CheckNote): string[] => (spentAnything(check) ? [costSentence(check)] : []);

/** Why a question that needs comments gets no check by itself: held against the posts it would seem not to fit. */
export const NONE_FOR_COMMENTS = 'This question is about the comments, and a check looks only at the posts, so none starts by itself.';

/** Whether a question left posts out because they have no comments; its check is about all of them. */
export const readsOnlyCommented = ({ posts, onlyCommented }: { posts: number; onlyCommented?: number }): boolean => onlyCommented !== undefined && posts < onlyCommented;

/** Beside the button of a digest’s check (#151): what it can tell. */
export const DIGEST_CHECK_CAN_TELL =
  'It reads some of the kept and left-out posts and says roughly how many that matter the filter left out; often it can only give a wide range.';
/** The same where no second model reads: nothing is asked then, and nothing paid. */
export const DIGEST_CHECK_UNREAD = 'It only counts what Jev said when the selection was made, because the second model is switched off, so it can only give a wide range.';

export const OWN_WRITER = 'This check is about the selection’s criteria, not about the instructions you gave the writer.';

/** The paragraph of the method note; the question as the check asked it is part of it. */
export function noteParagraph({ known, check, why, ownWriter }: LinkedCheck, onlyCommented = false): string[] {
  if (!known) return [NO_VERSION];
  if (why) return [`No check was made. ${why}`];
  if (!check || check.status === 'running') return [STILL_RUNNING];
  if (check.status === 'cancelled') return ['The check was cancelled, so there is no result.', ...paid(check)];
  if (check.status === 'failed') return [`The check failed: ${check.error ?? 'no reason was recorded.'}`, ...paid(check)];
  return [
    ...foundSentences(check),
    ...[judgedWords(check.measurement)].filter((s) => s !== null),
    ...(onlyCommented ? [ABOUT_ALL_POSTS] : []),
    judgedSentence(check),
    ...[readingSentence(check.reading, check.measurement.state)].filter((s) => s !== null),
    ...(check.measurement.state === 'measured' ? [bordersSentence(check.limits)] : []),
    check.about === 'criteria' ? `Each post was judged by these criteria: ${check.postQuestion}` : `Each post was asked: ${check.postQuestion}`,
    ...(ownWriter ? [OWN_WRITER] : []),
    `Checked ${utcTime(Date.parse(check.createdAt) / 1000)}.`,
    costSentence(check),
  ];
}
