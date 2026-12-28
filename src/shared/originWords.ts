// What an analysis says of the origins of its posts (#162), the same on its page and in its export.

import { formatNumber } from './format.js';
import { originNumbers, shareWords, TOO_FEW, type Counted, type DigestOriginCounts, type OriginRepeats, type OriginsView } from './origin.js';
import { countWords } from './words.js';

export const NOT_TOLD_WORDS = 'The models weren’t told where the posts came from. The counts are made by the app.';
export const QUIETER_WORDS = 'One that covers less time has fewer posts for that reason alone.';

export const SHARE_RULE_WORDS = 'The share is how many of an origin’s own posts that were read have findings. It is shown from 20 posts on.';
export const READ_UNKNOWN_WORDS = 'How many posts of each origin were read isn’t known any more.';
export const SEVERAL_WORDS = 'A post of several origins counts under each, so these can add up to more than the whole.';

/** The places that a comparison has something of: those with a post among those asked. */
export const placesAsked = ({ names, asked }: OriginsView): number[] => names.flatMap((_, place) => (asked[place]!.posts > 0 ? [place] : []));

export const noneWords = (posts: number): string => `${countWords(posts, 'post')} asked ${posts === 1 ? 'is' : 'are'} of neither: the origin is “none”.`;

export const severalIn = (origins: OriginsView): boolean => origins.asked.some((a) => a.shared > 0);

/**
 * A line for each origin of what the removal of repeats took from it, and one for the repeats that
 * can't be told; none where it took nothing.
 */
export function repeatLines(names: readonly string[], repeats: OriginRepeats): { name: string | null; words: string }[] {
  const lines =
    repeats.taken.some((n) => n > 0)
      ? names.map((name, place) => ({ name: name as string | null, words: `${formatNumber(repeats.taken[place]!)} of its posts were left out as repeats of a post that only another origin has.` }))
      : [];
  if (repeats.unknown > 0) {
    lines.push({
      name: null,
      words: repeats.unknown === 1
        ? 'For 1 post left out as a repeat, the post it repeats can’t be found again, so it isn’t known whose text it was.'
        : `For ${formatNumber(repeats.unknown)} posts left out as repeats, the posts they repeat can’t be found again, so it isn’t known whose text they were.`,
    });
  }
  return lines;
}

/** Under a statement: what it rests on of one origin, beside that origin's size. */
export function statementWords(origins: OriginsView, cited: readonly Counted[], place: number): string {
  const n = originNumbers(cited, place);
  const parts = [
    ...(n.findings > 0 ? [`${countWords(n.findings, 'finding')} in ${countWords(n.posts, 'post')} of ${countWords(n.channels, 'channel')}`] : []),
    ...(n.comments > 0 ? [`${countWords(n.comments, 'comment')} under ${countWords(n.underPosts, 'post')}`] : []),
  ];
  return `${n.findings + n.comments === 0 ? 'no finding' : parts.join(' and ')}${origins.read ? `, of ${countWords(origins.read[place]!, 'post')} read` : ''}`;
}

/** Beside the answer: what was asked of one origin and what has findings. */
export function originRowWords(origins: OriginsView, findings: readonly Counted[], place: number): string {
  const asked = origins.asked[place]!;
  if (asked.posts === 0) return 'none of the posts asked';
  const read = origins.read?.[place];
  const n = originNumbers(findings, place);
  const share = read === undefined ? null : shareWords(n.posts, read);
  return [
    `${countWords(asked.posts, 'post')} asked${read !== undefined && read < asked.posts ? `, ${formatNumber(read)} read` : ''}`,
    countWords(asked.channels, 'channel'),
    `${countWords(n.posts, 'post')} with findings`,
    ...(share === null ? [] : [share === TOO_FEW ? share : `share ${share}`]),
    ...(n.comments > 0 ? [`${countWords(n.comments, 'comment')} with findings under ${countWords(n.underPosts, 'post')}`] : []),
    ...(origins.incomplete?.includes(place) ? ['incomplete, so some of its posts may be missing'] : []),
  ].join(' · ');
}

/** What a digest says of one side's posts. */
export const digestOriginWords = (c: DigestOriginCounts): string =>
  [
    `${countWords(c.full, 'post')} in full`,
    c.gists === 1 ? '1 as a gist' : `${formatNumber(c.gists)} as gists`,
    `${formatNumber(c.leftOut)} left out for room`,
    ...(c.unread > 0 ? [`${formatNumber(c.unread)} not read`] : []),
    `${formatNumber(c.cited)} cited`,
  ].join(' · ');
