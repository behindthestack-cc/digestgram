import { describe, expect, it } from 'vitest';
import { mostWrittenIn } from '../../src/server/questions/postsLanguage.js';

/** The language most posts are written in, told once for a whole analysis (#111). All texts are invented. */

const EN = 'The council said that the new bridge will open in the spring and that it is safe.';
const RU = 'Совет сообщил, что новый мост откроют весной и что это безопасно для всех жителей.';
const UK = 'Рада повідомила, що новий міст відкриють навесні і що це безпечно для всіх мешканців.';
const FA = 'شورای شهر گفت پل جدید در بهار باز می‌شود و برای همه امن است.';
const AR = 'قال المجلس إن الجسر الجديد سيفتح في الربيع وإنه آمن لجميع السكان في المدينة.';
const HE = 'המועצה הודיעה שהגשר החדש ייפתח באביב ושהוא בטוח לכל התושבים.';
const UR = 'کونسل نے کہا کہ نیا پل بہار میں کھلے گا اور یہ سب کے لیے محفوظ ہے۔';

describe('the language most posts are written in', () => {
  it.each([
    ['English', [EN, EN, RU]],
    ['Russian', [RU, RU, EN, FA]],
    ['Ukrainian', [UK]],
    ['Persian', [FA, FA, AR, RU]],
    ['Arabic', [AR, AR, FA, EN]],
  ])('is %s', (language, texts) => {
    expect(mostWrittenIn(texts)).toBe(language);
  });

  it('is not told by a link or some Latin words in a post of another script', () => {
    expect(mostWrittenIn([`${FA} Reuters and the BBC https://example.org/the-bridge-that-is-in-the-news`])).toBe('Persian');
  });

  it('is not told by posts that show none', () => {
    expect(mostWrittenIn(['👍', '', 'OK', '2026', RU])).toBe('Russian');
    // Arabic script without a letter that only Persian or only Arabic writes so.
    expect(mostWrittenIn(['سلام'])).toBeNull();
  });

  it('is nobody’s guess when most posts are in a language the app can’t name', () => {
    expect(mostWrittenIn([HE, HE, EN])).toBeNull();
    expect(mostWrittenIn([UR, UR, FA])).toBeNull();
    expect(mostWrittenIn(['👍'])).toBeNull();
    expect(mostWrittenIn([])).toBeNull();
  });
});
