import { describe, expect, it } from 'vitest';
import { modelTextDirection } from '../src/shared/textDirection.js';

/** Which way a text stands that a model wrote (#162): never by its first letter alone. */

const PERSIAN_NAME_FIRST = 'رضا Karimi said that the northern pier stays closed.';
const PERSIAN = 'Portside گزارش داد که اسکله شمالی بسته می‌ماند.';
/** More Latin letters than Persian ones. */
const NAMES_IN_PERSIAN = 'Portside Harbour Council و Northern Pier از امروز بسته‌اند.';
const ARABIC = 'Portside قالت إن الرصيف الشمالي سيبقى مغلقا.';
const HEBREW = 'Portside אמרה שהמזח הצפוני יישאר סגור.';

describe('the direction of a text a model wrote', () => {
  it('is that of the answer’s language where the app knows it', () => {
    for (const language of ['English', 'english', 'en', 'German', 'Русский']) expect(modelTextDirection(PERSIAN_NAME_FIRST, language)).toBe('ltr');
    for (const language of ['Persian', 'Farsi', 'فارسی', 'fa', 'Arabic', 'العربية', 'Hebrew', 'Persian (Farsi)']) expect(modelTextDirection(NAMES_IN_PERSIAN, language)).toBe('rtl');
  });

  it('is that of most of its letters where the language isn’t known', () => {
    for (const language of [undefined, '', 'auto', 'The language of your question', 'The language most posts are written in', 'Klingon']) {
      expect(modelTextDirection(PERSIAN_NAME_FIRST, language)).toBe('ltr');
      for (const text of [PERSIAN, ARABIC, HEBREW]) expect(modelTextDirection(text, language)).toBe('rtl');
    }
  });

  it('is that of its letters where nearly all are of the other direction: the model didn’t write in that language', () => {
    expect(modelTextDirection('دیوار لازم است', 'English')).toBe('rtl');
    expect(modelTextDirection('The pier stays closed.', 'Persian')).toBe('ltr');
    // With a name in it that isn't.
    expect(modelTextDirection('Portside گزارش داد که اسکله شمالی تا بهار بسته می‌ماند.', 'English')).toBe('rtl');
    // Four in five letters and no fewer.
    expect([3, 4].map((n) => modelTextDirection(`${'ب'.repeat(n)} a`, 'English'))).toEqual(['ltr', 'rtl']);
    expect([3, 4].map((n) => modelTextDirection(`${'a'.repeat(n)} ب`, 'Persian'))).toEqual(['rtl', 'ltr']);
  });

  it('goes by the letters where languages of both directions are named', () => {
    expect(modelTextDirection(PERSIAN, 'Persian, with an English summary')).toBe('rtl');
    expect(modelTextDirection(PERSIAN_NAME_FIRST, 'Persian, with an English summary')).toBe('ltr');
  });

  it('doesn’t count the letters of addresses', () => {
    expect(modelTextDirection('اسکله بسته است ([خبر](https://t.me/harbour_news_of_the_north/12345)).')).toBe('rtl');
    expect(modelTextDirection('اسکله: t.me/harbour_news_of_the_north @harbour_news')).toBe('rtl');
  });

  it('is left to right for numbers and signs only, whatever the language', () => {
    for (const language of [undefined, 'Persian', 'English']) expect(modelTextDirection('12–15 % (+3)', language)).toBe('ltr');
    expect(modelTextDirection('۱۲ — ۱۵', 'Persian')).toBe('ltr');
    expect(modelTextDirection('', 'Persian')).toBe('ltr');
  });
});
