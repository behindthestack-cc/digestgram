// What a scope check says, in words for a beginner. Made by code from the numbers; no model decides.

import { formatNumber } from './format.js';
import { countWords } from './words.js';
import { type GroupView, type ScopeCheckView, type ScopeMeasurement, type ScopeReading, type ScopeResult } from './scopeCheck.js';
import type { ScopeExample } from './scopeSearch.js';
import { onSubscription } from './subscription.js';
import type { CheckAbout } from './wayOut.js';

const HEADLINES: Record<ScopeResult, string> = {
  fits: 'The question fits this selection.',
  may_miss: 'This selection may miss some posts that matter.',
  other: 'This selection was made for something else: most posts that matter were left out.',
  too_little: 'The collection has too little on this. A filter can’t help, but another walk might.',
};

/** A result as one of several that are still possible. */
const POSSIBLE: Record<ScopeResult, string> = {
  fits: 'the question fits',
  may_miss: 'the selection may miss some posts that matter',
  other: 'it was made for something else',
  too_little: 'the collection has too little on this',
};

/** The same results of a selection's own criteria, which a digest's check is of (#148). */
const CRITERIA_HEADLINES: Record<ScopeResult, string> = {
  fits: 'The filter kept what its criteria ask for.',
  may_miss: 'The filter may have left out some posts that its criteria ask for.',
  other: 'The filter left out most of the posts that its criteria ask for.',
  too_little: 'The collection has too little that the criteria ask for. A filter can’t help, but another walk might.',
};

const CRITERIA_POSSIBLE: Record<ScopeResult, string> = {
  fits: 'the filter kept them',
  may_miss: 'the filter may have left out some of them',
  other: 'the filter left out most of them',
  too_little: 'the collection has too few of them',
};

/** Where only “may miss some” and “made for something else” are left, the whole range is under “fits”: that much is known (#167). */
const MISSES: Record<CheckAbout, string> = {
  question: 'This selection misses posts that matter.',
  criteria: 'The filter left out posts that its criteria ask for.',
};

const CANT_TELL: Record<CheckAbout, string> = {
  question: 'This check can’t tell whether the selection fits your question.',
  criteria: 'This check can’t tell whether the filter kept the posts that matter.',
};

/** Where “fits” is out and three results are left, it is known that posts are missing or few. */
const CANT_TELL_WHY: Record<CheckAbout, string> = {
  question: 'This check can’t tell which it is: the selection misses posts that matter, or the collection has too little on this.',
  criteria: 'This check can’t tell which it is: the filter left out posts that matter, or the collection has too few of them.',
};

/** Three results or more would take a second reading: then the check says that it can’t tell. */
const cantTell = (m: ScopeMeasurement): boolean => m.results.length > 2;

const listed = (words: string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`);

/** Rounded so that the range never looks narrower than it is. */
const percentFrom = (share: number) => Math.floor(share * 100 + 1e-9);
const percentTo = (share: number) => Math.ceil(share * 100 - 1e-9);

const found = (g: GroupView, what: string): string => `${formatNumber(g.matching)} among ${formatNumber(g.answered)} ${what} ${g.answered === 1 ? 'post' : 'posts'}`;

/** Whose word it is where a person answered too (#167): the models may have found posts that the person rejected. */
export const BY_HAND_TOO = 'by the models and the answers given by hand,';
const BY_HAND = `B${BY_HAND_TOO.slice(1)}`;

/** The result in one plain sentence; when the check isn't sure, the range first and then what is left. */
export function resultSentence(m: ScopeMeasurement, about: CheckAbout = 'question'): string {
  const headlines = about === 'criteria' ? CRITERIA_HEADLINES : HEADLINES;
  const possible = about === 'criteria' ? CRITERIA_POSSIBLE : POSSIBLE;
  if (m.state === 'not_measured') return 'Not measured: too few of the asked posts got an answer from Jev.';
  if (m.results.length === 1) return headlines[m.results[0]!];
  // No share of the posts is said then: a range that wide would read as a result.
  const open = cantTell(m);
  const tooLittle = m.results.includes('too_little');
  const options = !open
    ? `So either ${listed(m.results.map((r) => possible[r]))}.`
    : m.results.includes('fits')
      ? `${CANT_TELL[about]}${tooLittle ? ' The collection may also have too little on this.' : ''}`
      : CANT_TELL_WHY[about];
  if (nothingFound(m)) {
    const groups = [
      { group: m.selected, what: 'selected' },
      { group: m.leftOut, what: 'left-out' },
    ].filter(({ group }) => group.posts > 0);
    const keptNone = !m.results.includes('fits') && !m.results.includes('may_miss');
    const still = groups.filter(({ group }) => group.high > 0).map(({ group, what }) => `up to ${formatNumber(group.high)} among the ${what} posts`);
    const none = m.judged ? `${BY_HAND} no post asked matters` : m.read ? 'No post that matters was found' : 'Jev found no post that matters';
    const seen = `${none}: ${groups.map(({ group, what }) => found(group, what)).join(' and ')}. There can still be ${still.join(' and ')}.`;
    if (keptNone) return `${seen} So either the collection has too little on this, or the selection misses them.`;
    return open ? `${options} ${seen}` : `${seen} ${options}`;
  }
  if (open || !m.share) return options;
  const from = percentFrom(m.share.low);
  const to = percentTo(m.share.high);
  const part = from < to ? `Between ${from}% and ${to}%` : from === 100 ? 'All' : from === 0 ? 'None' : `${from}%`;
  const misses = m.results.every((r) => r === 'may_miss' || r === 'other');
  return misses ? `${MISSES[about]} ${part} of them are in ${about === 'criteria' ? 'the selection' : 'it'}.` : `${part} of the posts that matter are in the selection. ${options}`;
}

/** What a check that can’t tell still gives (#151): of its examples only the posts the second model calls matching, where there are any. */
export function shownExamples<T extends Pick<ScopeExample, 'second'>>(m: ScopeMeasurement, examples: T[]): T[] {
  const second = cantTell(m) ? examples.filter((e) => e.second) : [];
  return second.length > 0 ? second : examples;
}

/** How many posts a check that can’t tell leads to; null where it does tell or has none. */
export const postsToRead = (m: ScopeMeasurement, examples: Pick<ScopeExample, 'second'>[]): number | null => (cantTell(m) && examples.filter((e) => e.second).length) || null;

const nothingFound = (m: ScopeMeasurement): boolean => m.results.length > 1 && m.selected.matching === 0 && m.leftOut.matching === 0 && !m.leftOut.known;

/** Whether what is known to match says more about the left-out posts than the sample's own number; never where the sample is all of them. */
export const knownLeads = ({ known = 0, missed, point, asked, posts }: GroupView): boolean => asked < posts && known > 0 && (missed === true || known > (point ?? 0));

/** Where the search knows of matching posts and the random sample held none, or too few for them; null otherwise. */
export function rareSentence(m: ScopeMeasurement): string | null {
  const { known = 0, answered, matching, missed } = m.leftOut;
  if (m.state === 'not_measured' || known === 0 || answered === 0) return null;
  if (matching === 0) {
    return `This subject is rare: ${m.judged ? `${BY_HAND_TOO} ` : ''}the random sample of the left-out posts held none of it, and only the search found ${known === 1 ? 'this one' : `these ${formatNumber(known)}`}. The estimate can’t say exactly how many there are.`;
  }
  // “Only” so many where more are known: with every post asked the two can be the same number.
  return missed && known > matching ? `The random sample of the left-out posts held only ${formatNumber(matching)} of them, so the estimate is too low: the search found more than it allows for.` : null;
}

const exact = (g: GroupView): boolean => g.low === g.high;
/** “about 220”, or the number alone where every post was asked. */
const about = (g: GroupView): string => (exact(g) ? formatNumber(g.low) : `about ${formatNumber(Math.round(g.point ?? 0))}`);
/** “ (between 150 and 310)”; nothing where the number is exact. */
const between = (g: GroupView): string => (exact(g) ? '' : ` (between ${formatNumber(g.low)} and ${formatNumber(g.high)})`);
const amount = (g: GroupView): string => (g.matching === 0 && !exact(g) ? `at most ${formatNumber(g.high)}` : `${about(g)}${between(g)}`);

/** One sentence of numbers; null where there are none or the result's sentence says them. */
export function numbersSentence(m: ScopeMeasurement): string | null {
  if (m.state === 'not_measured' || nothingFound(m)) return null;
  const { selected, leftOut } = m;
  const those = selected.low === 1 && selected.high === 1 ? 'post that matters' : 'posts that matter';
  // The range follows what it is a range of.
  const whole = `the selection has ${selected.matching === 0 && !exact(selected) ? `at most ${formatNumber(selected.high)} ${those}` : `${about(selected)} ${those}${between(selected)}`}`;
  if (leftOut.posts === 0) return `No post was left out by Jev; ${whole}.`;
  if (selected.high === 0 && leftOut.high === 0) return m.judged ? `${BY_HAND} no post matters.` : 'No post that matters was found.';
  // “Of them” where the sentence has said before what is counted.
  const kept = `the selection has ${amount(selected)} of them`;
  if (knownLeads(leftOut)) {
    // What a model says of single posts is no lower end: some of them may not match.
    const range = exact(leftOut) ? '' : ` (between ${formatNumber(leftOut.low)} and ${formatNumber(leftOut.high)} may matter)`;
    const who = m.judged ? BY_HAND : m.read ? 'The models say that' : 'Jev says that';
    return `${who} ${countWords(leftOut.known!, 'left-out post matches', 'left-out posts match')}${range}; ${whole}.`;
  }
  if (leftOut.matching === 0 && leftOut.high > 0) {
    const asked = `of the ${formatNumber(leftOut.answered)} left-out posts asked`;
    const none = m.judged ? `${BY_HAND} none ${asked} matters` : m.read ? `None ${asked} was found to match` : `Jev found none among ${countWords(leftOut.answered, 'left-out post')}`;
    return `${none}. There can still be up to ${formatNumber(leftOut.high)}; ${kept}.`;
  }
  if (leftOut.high === 0) return `${m.judged ? `${BY_HAND} no left-out post matters` : 'No left-out post was found to matter'}; ${whole}.`;
  const one = about(leftOut) === 'about 1' || about(leftOut) === '1';
  const words = `${about(leftOut)} ${one ? 'post that matters was' : 'posts that matter were'} left out${between(leftOut)}; ${kept}.`;
  return words[0]!.toUpperCase() + words.slice(1);
}

/** Why the range is wide, for a selection with few posts that matter; null when it isn't the reason. */
export function wideSentence(m: ScopeMeasurement): string | null {
  // Where the check can’t tell, no range of the share stands for it to explain.
  if (m.state !== 'measured' || m.results.length < 2 || cantTell(m) || nothingFound(m) || !m.share || m.selected.high >= 100) return null;
  return 'The range is wide because the selection has few posts that matter: a few more found outside it change the share a lot.';
}

/** What the ranges mean; null where every number is exact. */
export function rangeMeans(m: ScopeMeasurement): string | null {
  if (m.state === 'not_measured') return null;
  const groups = [m.selected, m.leftOut];
  const refused = m.selected.refused + m.leftOut.refused;
  const words = [
    groups.some((g) => g.answered + g.refused < g.posts || ((m.read ?? 0) > 0 && !exact(g)))
      ? 'A number with a range is worked out from a random sample: the true number lies inside the range in about 9 of 10 checks. It is hardest for a large selection with only a few posts that matter.'
      : '',
    (m.read ?? 0) > 0 ? 'Posts that Jev calls under 5% likely are counted as not matching unless the second model finds one that does, so there can be more than the range says.' : '',
    refused > 0 ? `Jev refused ${countWords(refused, 'post')}. All of them may matter or none, and the ranges hold both.` : '',
  ].filter(Boolean);
  return words.length > 0 ? words.join(' ') : null;
}

/** Why no larger sample is offered to a check that isn’t sure (#151). */
export const WONT_SETTLE_WORDS = 'A larger sample wouldn’t settle it: the second model is too often wrong about posts like these.';

export const SMALLER_WORDS = 'The samples are smaller than usual, to keep the check under the most it may cost.';

export const notSampledWords = ({ notSampled }: Pick<ScopeCheckView, 'notSampled'>): string => {
  const parts = [
    notSampled.nearDuplicates > 0 ? `${countWords(notSampled.nearDuplicates, 'near-duplicate')}` : '',
    notSampled.noText > 0 ? `${countWords(notSampled.noText, 'post')} without text` : '',
    notSampled.other > 0 ? `${countWords(notSampled.other, 'post')} that the rules before Jev dropped (too short, only a link, advertising and the like)` : '',
  ].filter(Boolean);
  return notSampled.total === 0
    ? 'Every post of the collection could be drawn.'
    : `${countWords(notSampled.total, 'post was', 'posts were')} not sampled: ${parts.join(', ')}.`;
};

const underWords = ({ underPosts, underRead }: ScopeReading): string => {
  if (underPosts === 0) return '';
  const posts = `${formatNumber(underPosts)} sampled posts that Jev called under 5% likely`;
  return underRead > 0 ? `Of the ${posts}, it looked at ${formatNumber(underRead)}.` : `Nobody looked at the ${posts}.`;
};

/** What the second model did (#147); null where there is nothing to say yet. */
export function readingSentence(reading: ScopeReading | null, state?: ScopeMeasurement['state']): string | null {
  if (!reading) return null;
  const inPosts = onSubscription(reading.model) !== null;
  // Without a result there are no counts to speak of, only why there is none. A limit in posts is never why.
  if (state === 'not_measured') return reading.limited && !inPosts ? 'The check reached the limit of what it may cost.' : null;
  if (reading.note === 'off') return 'No second model reads after Jev here (it is switched off), so the ranges are wide.';
  if (reading.note !== null && reading.read === 0) {
    return `The second model couldn’t be asked${reading.why ? ` (${reading.why})` : ''}, so the numbers rest on Jev’s answers alone and the ranges are wide.`;
  }
  if (reading.read === 0) {
    const limit = inPosts ? 'its limit in posts on your Claude subscription' : 'the limit of what it may cost';
    return reading.limited ? `The check reached ${limit} before a second model could read, so the numbers rest on Jev’s answers alone and the ranges are wide.` : null;
  }
  const unanswered = reading.planned - reading.read;
  return [
    `A second model read ${formatNumber(reading.read)} of the posts that were asked. It is often wrong about a single post, and its count can be a third too high or too low; the ranges allow for that.`,
    reading.limited && reading.costKnown ? `It read fewer than it would have, because of ${inPosts ? 'the limit in posts of a check on your Claude subscription' : 'the cost'}.` : '',
    reading.costKnown ? '' : 'Its price isn’t known, so it read only a few, and the cost shown may be too low.',
    unanswered > 0 && !reading.limited ? `${countWords(unanswered, 'post')} it was to read got no answer${reading.why ? ` (${reading.why})` : ''}.` : '',
    // At the limit nobody counts which of the others were asked at all.
    unanswered > 0 && reading.limited && reading.why ? `Some of its requests failed (${reading.why}).` : '',
    underWords(reading),
  ]
    .filter(Boolean)
    .join(' ');
}

/** What stands above the left-out posts that are shown: whose word it is that they match. */
export function exampleHeading(examples: Pick<ScopeExample, 'second'>[], m?: ScopeMeasurement): { title: string; note: string | null } {
  const second = examples.filter((e) => e.second).length;
  if (m && cantTell(m) && second === examples.length && second > 0) {
    return {
      title: second === 1 ? 'This left-out post looks as if it matters; read it yourself' : 'These left-out posts look as if they matter; read them yourself',
      note: 'A second model says so, and it is often wrong about a single post.',
    };
  }
  if (second === 0) return { title: 'Left out, and Jev says these match', note: 'It can be wrong about a single post, so look for yourself.' };
  if (second === examples.length) {
    return { title: 'Left out, and a second model says these match', note: 'It is often wrong about a single post, so look for yourself.' };
  }
  return { title: 'Left out, and they seem to match', note: 'A second model says some of these match. No model is reliable about a single post, so look for yourself.' };
}

/** Beside a result. The check's page is reached from many questions, so this holds for each of them (#125). */
export const ABOUT_ALL_POSTS = 'This is about all posts of the selection, also where a question reads only those with comments.';
