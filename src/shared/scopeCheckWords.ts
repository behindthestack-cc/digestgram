// What a scope check says, in words for a beginner. Made by code from the numbers; no model decides.

import { formatNumber } from './format.js';
import { countWords } from './words.js';
import type { GroupView, ScopeCheckView, ScopeMeasurement, ScopeResult } from './scopeCheck.js';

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

const listed = (words: string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`);

/** Rounded so that the range never looks narrower than it is. */
const percentFrom = (share: number) => Math.floor(share * 100 + 1e-9);
const percentTo = (share: number) => Math.ceil(share * 100 - 1e-9);

const found = (g: GroupView, what: string): string => `${formatNumber(g.matching)} among ${formatNumber(g.answered)} ${what} ${g.answered === 1 ? 'post' : 'posts'}`;

/** The result in one plain sentence; when the check isn't sure, the range first and then what is left. */
export function resultSentence(m: ScopeMeasurement): string {
  if (m.state === 'not_measured') return 'Not measured: too few of the asked posts got an answer from Jev.';
  if (m.results.length === 1) return HEADLINES[m.results[0]!];
  const options = `So either ${listed(m.results.map((r) => POSSIBLE[r]))}.`;
  if (m.selected.matching === 0 && m.leftOut.matching === 0) {
    const left = m.leftOut.posts > 0 ? ` There can still be up to ${formatNumber(m.leftOut.high)} of them among the left-out posts.` : '';
    return `Jev found no post that matters: ${found(m.selected, 'selected')} and ${found(m.leftOut, 'left-out')}.${left} So either the collection has too little on this, or the selection misses them.`;
  }
  if (!m.share) return options;
  const from = percentFrom(m.share.low);
  const to = percentTo(m.share.high);
  return `Between ${from}% and ${to}% of the posts that matter are in the selection. ${options}`;
}

const exact = (g: GroupView): boolean => g.low === g.high;
/** “about 220”, or the number alone where every post was asked. */
const about = (g: GroupView): string => (exact(g) ? formatNumber(g.low) : `about ${formatNumber(Math.round(g.point ?? 0))}`);
/** “ (between 150 and 310)”; nothing where the number is exact. */
const between = (g: GroupView): string => (exact(g) ? '' : ` (between ${formatNumber(g.low)} and ${formatNumber(g.high)})`);
const amount = (g: GroupView): string => `${about(g)}${between(g)}`;

/** One sentence of numbers. */
export function numbersSentence(m: ScopeMeasurement): string | null {
  if (m.state === 'not_measured') return null;
  const { selected, leftOut } = m;
  const kept = `the selection has ${amount(selected)}`;
  const those = selected.low === 1 && selected.high === 1 ? 'post that matters' : 'posts that matter';
  if (leftOut.posts === 0) return `No post was left out by Jev; ${kept} ${those}.`;
  if (leftOut.matching === 0 && leftOut.high > 0) {
    return `Jev found none among ${countWords(leftOut.answered, 'left-out post')}. There can still be up to ${formatNumber(leftOut.high)}; ${kept}.`;
  }
  const one = leftOut.low === 1 && leftOut.high === 1;
  const words = `${about(leftOut)} ${one ? 'post that matters was' : 'posts that matter were'} left out${between(leftOut)}; ${kept}.`;
  return words[0]!.toUpperCase() + words.slice(1);
}

/** Why the range is wide, for a selection with few posts that matter; null when it isn't the reason. */
export function wideSentence(m: ScopeMeasurement): string | null {
  if (m.state !== 'measured' || m.results.length < 2 || !m.share || m.selected.high >= 100) return null;
  return `The range is wide because the selection has few posts that matter (${amount(m.selected)}): a few more found outside it change the share a lot.`;
}

export const RANGE_MEANS =
  'Only a random sample was asked, so each number has a range: the true number lies inside it in at least 9 of 10 checks.';

export const SMALLER_WORDS = 'The samples are smaller than usual, to keep the check under 0.03 USD.';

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
