// What an analysis says of the origins of its posts (#162), the same on its page and in its export.

import { formatNumber } from './format.js';
import { originNumbers, shareWords, TOO_FEW, type Counted, type OriginsView } from './origin.js';
import { countWords } from './words.js';

export const NOT_TOLD_WORDS = 'The models weren’t told where the posts came from. The counts are made by the app.';
export const QUIETER_WORDS = 'A side that covers less time isn’t quieter for it.';

export const SHARE_RULE_WORDS = 'The share is of the origin’s own posts that were read. A share is shown from 20 posts on.';
export const SEVERAL_WORDS = 'A post of several origins counts under each, so these add up to more than the whole.';

export const severalIn = (origins: OriginsView): boolean => origins.asked.some((a) => a.shared > 0);

/** Under a statement: what it rests on of one origin, beside that origin's size. */
export function statementWords(origins: OriginsView, cited: readonly Counted[], place: number): string {
  const n = originNumbers(cited, place);
  const parts = [
    ...(n.findings > 0 || n.comments === 0 ? [`${countWords(n.findings, 'finding')} in ${countWords(n.posts, 'post')} of ${countWords(n.channels, 'channel')}`] : []),
    ...(n.comments > 0 ? [`${countWords(n.comments, 'comment')} under ${countWords(n.underPosts, 'post')}`] : []),
  ];
  return `${parts.join(' and ')}, of ${countWords(origins.read[place]!, 'post')} read`;
}

/** Beside the answer: what was asked of one origin and what has findings. */
export function originRowWords(origins: OriginsView, findings: readonly Counted[], place: number): string {
  const asked = origins.asked[place]!;
  const read = origins.read[place]!;
  const n = originNumbers(findings, place);
  const share = shareWords(n.posts, read);
  return [
    `${countWords(asked.posts, 'post')} asked${read < asked.posts ? `, ${formatNumber(read)} read` : ''}`,
    countWords(asked.channels, 'channel'),
    `${countWords(n.posts, 'post')} with findings`,
    share === TOO_FEW ? share : `share ${share}`,
    ...(n.comments > 0 ? [`${countWords(n.comments, 'comment')} with findings under ${countWords(n.underPosts, 'post')}`] : []),
  ].join(' · ');
}
