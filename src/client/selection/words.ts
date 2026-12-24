// Amounts and times of asking Jev, in words.

import { formatNumber } from '../ui';
import type { PrefilterSettings } from '../../shared/prefilterSettings';

/** A cost. Null when the model's price isn't known, which is never the same as nothing. */
export function usdWords(usd: number | null): string {
  if (usd === null) return 'the price isn’t known';
  if (usd === 0) return 'nothing';
  return usd < 0.01 ? 'under 0.01 USD' : `${usd.toFixed(2)} USD`;
}

/** The same as the end of a sentence about what is about to start. */
export const expectedCost = (usd: number | null): string => (usd === null ? 'the price isn’t known' : `expected cost ${usdWords(usd)}`);

export const countWords = (n: number, one: string, many = `${one}s`): string => `${formatNumber(n)} ${n === 1 ? one : many}`;

export function timeWords(seconds: number): string {
  if (seconds < 90) return `about ${countWords(Math.max(1, seconds), 'second')}`;
  return `about ${countWords(Math.round(seconds / 60), 'minute')}`;
}

/** What the rules do now, in one line. */
export function rulesSummary(r: PrefilterSettings): string {
  return [
    `at least ${r.minTextLength} letters`,
    r.dropLinkOnly ? 'link-only posts dropped' : 'link-only posts kept',
    r.dropForwards ? 'forwards dropped' : 'forwards kept',
    r.minViews > 0 ? `at least ${r.minViews} views` : 'any number of views',
    r.dropAdPatterns ? `adverts dropped (${countWords(r.adPatterns.filter((p) => p.trim()).length, 'pattern')})` : 'adverts kept',
    `near-duplicates from ${r.nearDuplicateThreshold}`,
    r.languages.length > 0 ? `only ${r.languages.join(', ')}` : 'all languages',
  ].join(' · ');
}
