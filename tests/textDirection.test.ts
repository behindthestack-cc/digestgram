import { describe, expect, it } from 'vitest';
import { modelTextDirection } from '../src/shared/textDirection.js';

/** Which way a text stands that a model wrote (#162): never by its first letter alone. */

const PERSIAN_NAME_FIRST = 'رضا Karimi said that the northern pier stays closed.';
const PERSIAN = 'Portside گزارش داد که اسکله شمالی بسته می‌ماند.';
const ARABIC = 'Portside قالت إن الرصيف الشمالي سيبقى مغلقا.';
const HEBREW = 'Portside אמרה שהמזח הצפוני יישאר סגור.';

describe('the direction of a text a model wrote', () => {
  it('is that of the answer’s language where the app knows it', () => {
    for (const language of ['English', 'english', 'en', 'German', 'Русский']) expect(modelTextDirection(PERSIAN_NAME_FIRST, language)).toBe('ltr');
    for (const language of ['Persian', 'Farsi', 'فارسی', 'fa', 'Arabic', 'العربية', 'Hebrew', 'Persian (Farsi)']) expect(modelTextDirection('Portside said so.', language)).toBe('rtl');
  });

  it('is that of most of its letters where the language isn’t known', () => {
    for (const language of [undefined, '', 'auto', 'The language of your question', 'The language most posts are written in', 'Klingon']) {
      expect(modelTextDirection(PERSIAN_NAME_FIRST, language)).toBe('ltr');
      for (const text of [PERSIAN, ARABIC, HEBREW]) expect(modelTextDirection(text, language)).toBe('rtl');
    }
  });

  it('is left to right for numbers and signs only, whatever the language', () => {
    for (const language of [undefined, 'Persian', 'English']) expect(modelTextDirection('12–15 % (+3)', language)).toBe('ltr');
    expect(modelTextDirection('۱۲ — ۱۵', 'Persian')).toBe('ltr');
    expect(modelTextDirection('', 'Persian')).toBe('ltr');
  });
});
