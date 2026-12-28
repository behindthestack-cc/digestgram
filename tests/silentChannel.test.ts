import { describe, expect, it } from 'vitest';
import { isSilent, lastPostOf } from '../src/shared/silentChannel.js';

/** When a channel counts as silent, and when it last posted (#59, D11). */

const DAY = 86400;
const now = Date.UTC(2026, 11, 28, 12) / 1000;

describe('isSilent', () => {
  for (const [when, end] of [['now', now], ['an end in the past', now - 100 * DAY]] as const) {
    for (const [window, hours, days] of [
      ['shorter than 7 days', 24, 7],
      ['longer than 7 days', 720, 30],
    ] as const) {
      it(`with ${when} and a window ${window}, the limit is ${days} days before the end`, () => {
        const limit = end - days * DAY;
        expect(isSilent(limit + 1, end - hours * 3600, end)).toBe(false);
        expect(isSilent(limit - 1, end - hours * 3600, end)).toBe(true);
      });
    }
  }

  it('takes a channel without any post for silent, and not one whose last post is not known', () => {
    expect(isSilent('none', now - DAY, now)).toBe(true);
    expect(isSilent(null, now - DAY, now)).toBe(false);
  });
});

describe('lastPostOf', () => {
  const posts = (reach: 'whole' | 'cut', ...dates: number[]) => Object.assign(dates.map((date) => ({ date })), { reach });

  it('is the date of the newest post', () => {
    expect(lastPostOf(posts('cut', 300, 200, 100))).toBe(300);
  });

  it('skips a post with the date 0, as a deleted message comes back', () => {
    expect(lastPostOf(posts('cut', 0, 200))).toBe(200);
  });

  it('is "none" without a post when the channel was read to its first one, and not known when the reading was cut', () => {
    expect(lastPostOf(posts('whole'))).toBe('none');
    expect(lastPostOf(posts('cut'))).toBeNull();
  });
});
