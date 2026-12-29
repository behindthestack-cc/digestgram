import { describe, expect, it } from 'vitest';
import { priceWords } from '../src/shared/subscription.js';
import { countWords } from '../src/shared/words.js';
import { formatDay, formatDateTime, formatUsd } from '../src/client/ui.js';
import { expectedCost, usdWords } from '../src/client/selection/words.js';

/** One way for amounts, dates and money on every page (#93). */

describe('a count', () => {
  it('uses the form for one and for many', () => {
    expect(countWords(1, 'post')).toBe('1 post');
    expect(countWords(0, 'post')).toBe('0 posts');
    expect(countWords(5496, 'post')).toBe('5,496 posts');
    // A digest from before a number was stored.
    expect(countWords(undefined, 'post')).toBe('— posts');
    expect(countWords(1, 'post has', 'posts have')).toBe('1 post has');
  });
});

describe('a date', () => {
  it('is written the same way whatever the machine’s locale', () => {
    const noon = new Date(2026, 11, 7, 12, 0);
    expect(formatDay(noon.getTime() / 1000)).toBe('Dec 7, 2026');
    expect(formatDateTime(noon.toISOString())).toBe('Dec 7, 2026, 12:00 PM');
  });
});

describe('money', () => {
  it.each([
    ['OpenRouter alone', 0.08, undefined, '$0.08'],
    ['the Claude subscription alone, which is neither free nor unpriced', 0, 152000, '152,000 tokens on your Claude subscription'],
    ['both', 0.004, 152000, 'under $0.01 · 152,000 tokens on your Claude subscription'],
    ['the subscription where no price in dollars is known', null, 900, '900 tokens on your Claude subscription'],
  ])('of %s is said with what was used', (_source, usd, tokens, words) => {
    expect(priceWords(usd, tokens)).toBe(words);
  });

  it('is written with a dollar sign everywhere', () => {
    expect(formatUsd(0.08)).toBe('$0.08');
    expect(usdWords(0.08)).toBe('$0.08');
    expect(formatUsd(0)).toBe('$0.00');
    // Under a cent the size is what counts, not five decimals beside "$0.08".
    expect(formatUsd(0.001)).toBe('under $0.01');
    expect(usdWords(0.001)).toBe('under $0.01');
    expect(expectedCost(0.16)).toBe('expected cost $0.16');
    expect(usdWords(null)).toBe('the price isn’t known');
  });
});
