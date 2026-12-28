import { describe, expect, it } from 'vitest';
import { isSilent, lastPostOf, lastPostWords } from '../src/shared/silentChannel.js';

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

describe('lastPostWords', () => {
  // The reader's clock, whatever time zone this runs in.
  const at = (year: number, month: number, day: number, hour = 12, minute = 0) => new Date(year, month - 1, day, hour, minute).getTime() / 1000;
  const today = at(2026, 12, 28);

  it.each([
    ['a post of today', at(2026, 12, 28, 0, 0), false, today, 'last post today'],
    ['a post of yesterday', at(2026, 12, 27), false, today, 'last post yesterday'],
    ['an older post', at(2026, 12, 25), false, today, 'last post 3 days ago'],
    ['silent since this year', at(2026, 12, 3), true, today, 'silent since 3 December'],
    ['silent since an earlier year', at(2024, 3, 9), true, today, 'silent since March 2024'],
    ['a channel without posts', 'none' as const, true, today, 'no posts'],
    ['a last post that is not known', null, false, today, 'last post not known'],
    ['23:50 seen one minute before midnight', at(2026, 12, 27, 23, 50), false, at(2026, 12, 27, 23, 59), 'last post today'],
    ['23:50 seen one minute after midnight', at(2026, 12, 27, 23, 50), false, at(2026, 12, 28, 0, 1), 'last post yesterday'],
    ['31 December seen on 1 January', at(2026, 12, 31), false, at(2027, 1, 1), 'last post yesterday'],
    ['silent since 31 December, seen in January', at(2026, 12, 31), true, at(2027, 1, 10), 'silent since December 2026'],
    ['a post of tomorrow, by a clock that runs behind', at(2026, 12, 29, 0, 1), false, at(2026, 12, 28, 23, 59), 'last post today'],
  ])('%s', (_, lastPost, silent, now, words) => {
    expect(lastPostWords(lastPost, silent, now)).toBe(words);
  });
});
