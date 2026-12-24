import { describe, expect, it } from 'vitest';
import { checkDay } from '../src/server/days/check.js';

const posted = (iso: string) => Date.parse(iso) / 1000;

/** A post that says `words` somewhere, and a finding whose quote is the whole sentence. */
function check(value: string, sentence: string, at = '2026-12-28T10:00:00Z', text = sentence) {
  return checkDay({ value, quote: sentence, text, date: posted(at) });
}

describe('what code can notice', () => {
  it('a converted month too early, with the right original in brackets', () => {
    const mark = check('2026-11-26 (۵ دی ۱۴۰۵)', 'تظاهرات ۵ دی ۱۴۰۵ برگزار شد.');
    expect(mark).toMatchObject({ rule: 'converted', words: '۵ دی ۱۴۰۵', expected: ['2026-12-26'] });
    expect(mark!.long).toBe('The day doesn’t fit the post: it says ۵ دی ۱۴۰۵, which is 26 December 2026.');
    expect(mark!.short).toBe('the post says 26 Dec 2026');
  });

  it('last year instead of this one', () => {
    const mark = check('2025-12-26 (۵ دی)', 'تظاهرات ۵ دی برگزار شد.');
    expect(mark).toMatchObject({ rule: 'year', expected: ['2026-12-26', '2027-12-26'] });
    expect(mark!.short).toBe('nearest to the post is 26 Dec 2026');
    expect(mark!.long).toBe(
      'The day doesn’t fit the post: it says ۵ دی without a year. Around the day of the post that is 26 December 2026 or 26 December 2027.',
    );
  });

  it('last year instead of this one, with a weekday that shows it', () => {
    expect(check('2025-12-22 (Tuesday, 22 December)', 'The strike began on Tuesday, 22 December.')).toMatchObject({ rule: 'year' });
  });

  it('a weekday that doesn’t fit', () => {
    const mark = check('2026-12-23 (on Tuesday)', 'The minister spoke on Tuesday.');
    expect(mark).toMatchObject({ rule: 'weekday', words: 'on Tuesday' });
    expect(mark!.long).toBe('The day doesn’t fit the post: it says on Tuesday, and 23 December 2026 is a Wednesday.');
  });

  it('a year the post doesn’t give', () => {
    expect(check('2019-03-05 (5 March)', 'Elections are set for 5 March.')).toMatchObject({ rule: 'year', expected: ['2026-03-05', '2027-03-05'] });
  });

  it('reads the words of the quote where the value has none in brackets', () => {
    expect(check('2025-12-26', 'اعتراضات روز ۵ دی آغاز شد.')).toMatchObject({ rule: 'year', words: '۵ دی' });
    expect(check('2025-12-22', 'The strike began on 22 December.')).toMatchObject({ rule: 'year', words: '22 December' });
  });

  it.each([
    ['Persian', 'دوشنبه ۴ دی', '2026-12-24'],
    ['Russian', '5 января', '2027-02-05'],
    ['Russian with its ordinal', '5-го января', '2027-02-05'],
    ['Arabic', '٥ يناير', '2027-02-05'],
    ['Arabic of the Levant', '5 كانون الثاني', '2027-02-05'],
    ['Persian name of a Gregorian month', '۵ ژانویه', '2027-02-05'],
    ['Ukrainian', '5 січня', '2027-02-05'],
    ['Spanish', '5 de enero', '2027-02-05'],
    ['German', '5. Januar', '2027-02-05'],
    ['French', '5 janvier', '2027-02-05'],
    ['Italian', '5 gennaio', '2027-02-05'],
    ['Portuguese', '5 de janeiro', '2027-02-05'],
    ['Polish', '5 stycznia', '2027-02-05'],
    ['Dutch', '5 januari', '2027-02-05'],
    ['Turkish', '5 Ocak', '2027-02-05'],
    ['English, month first', 'January 5th', '2027-02-05'],
    ['Latin letters for the Iranian month', '5 Dey', '2026-11-26'],
    ['Latin letters, another spelling', '5 Bahman', '2027-02-25'],
    ['digits, day and month', '05.01.', '2027-03-05'],
    ['digits of the Iranian calendar', '۱۴۰۵/۱۰/۰۵', '2026-11-26'],
  ])('understands %s', (_, words, wrong) => {
    expect(check(`${wrong} (${words})`, `x ${words} y`, '2026-12-28T10:00:00Z')).not.toBeNull();
  });
});

describe('a bracket that writes the post’s words another way', () => {
  const post = 'گزارش شده است که حمله در ۲۱ نوامبر (۳۰ آبان) انجام شد.';

  it('is compared by the post’s own words', () => {
    expect(check('2025-11-21 (21 November / 30 Aban)', post, '2026-12-03T10:00:00Z')).toMatchObject({ rule: 'year', words: '۲۱ نوامبر', expected: ['2026-11-21', '2027-11-21'] });
    expect(check('2026-11-21 (21 November / 30 Aban)', post, '2026-12-03T10:00:00Z')).toBeNull();
  });

  it('takes no year from the model', () => {
    expect(check('2025-11-21 (21 November 2025)', post, '2026-12-03T10:00:00Z')).toMatchObject({ rule: 'year' });
  });

  it('is not used where the post names no such day', () => {
    expect(check('2025-11-22 (22 November)', post, '2026-12-03T10:00:00Z')).toBeNull();
  });

  it('is not used where its two days are not one', () => {
    expect(check('2025-11-25 (21 November / 2 Azar)', 'در ۲۱ نوامبر و ۲ آذر', '2026-12-03T10:00:00Z')).toBeNull();
  });
});

describe('what is right is not marked', () => {
  it.each([
    ['an announced day in the next year', '2027-01-05 (5 January)', 'The vote will be on 5 January.', '2026-12-28'],
    ['a post from the first days of January about December', '2026-12-30 (30 December)', 'The protest of 30 December grew.', '2027-01-02'],
    ['an anniversary with its year', '2019-12-05 (5 December 2019)', 'Since 5 December 2019 the prisoner is held.', '2026-12-28'],
    ['an anniversary whose year stands in the quote only', '2019-12-05 (5 December)', 'Held since 5 December 2019.', '2026-12-28'],
    ['a day around midnight, a day after the post', '2026-12-29 (29 December)', 'The curfew of 29 December starts.', '2026-12-28T23:50:00Z'],
    ['a day around midnight, a day before the post', '2026-12-28 (28 December)', 'At midnight, 28 December.', '2026-12-29T00:10:00Z'],
    ['29 February in the leap year before', '2024-02-29 (29 February)', 'On 29 February it started.', '2026-12-28'],
    ['30 Esfand in the leap year', '2025-03-20 (۳۰ اسفند)', 'در ۳۰ اسفند', '2026-12-28'],
    ['a converted day with the right original', '2026-12-26 (۵ دی)', 'تظاهرات ۵ دی برگزار شد.', '2026-12-28'],
    ['a weekday that fits', '2026-12-22 (Tuesday)', 'The minister spoke on Tuesday.', '2026-12-28'],
    ['digits that read either way', '2027-05-12 (5/12)', 'Meeting 5/12 here.', '2026-12-28'],
    ['two days in the quote, one of which fits', '2026-12-05', 'On 5 December and again on 9 December.', '2026-12-28'],
  ])('%s', (_, value, sentence, at) => {
    expect(check(value, sentence, `${at.slice(0, 10)}T${at.slice(11) || '10:00:00Z'}`)).toBeNull();
  });
});

describe('when the post can be read in two ways, nothing is marked', () => {
  it.each([
    ['a value without a full day', '2025 (۵ دی)', 'در ۵ دی'],
    ['a bare year in a sentence', 'The plant opened in 2019.', 'The plant opened.'],
    ['only the day of the post in the bracket', 'last week (post of 2026-12-28)', 'It happened last week.'],
    ['words code doesn’t know', '2025-12-26 (روز پس از ۵ دی)', 'روز پس از ۵ دی'],
    ['a day after the named one', '2025-12-26 (the day after 25 December)', 'The day after 25 December.'],
    ['a range of days', '2025-12-26 (5-7 January)', 'Talks 5-7 January.'],
    ['two days in the quote, none tied', '2025-03-01', 'On 5 December and again on 9 December.'],
    ['one day in the quote that has nothing to do with the value', '2026-12-21', 'The talks of 5 January resume.'],
    ['a year elsewhere in the quote', '2025-12-26 (۵ دی)', 'در ۵ دی، مانند ۱۳۹۸'],
    ['words that aren’t in the post', '2025-12-26 (۵ دی)', 'something else'],
    ['the night before a weekday', '2026-12-24 (شب جمعه)', 'شب جمعه'],
    ['another calendar', '2025-12-26 (۵ رجب)', '۵ رجب'],
    ['two full days', '2025-12-26 to 2025-12-27 (۵ دی)', '۵ دی'],
    ['a day that no calendar has', '2025-13-40 (۵ دی)', '۵ دی'],
    ['digits that are no date in running text', '2025-12-26', 'Version 5.12 is out.'],
    ['the word for fog', '2025-12-26', '۵ مه غلیظ بود'],
  ])('%s', (_, value, sentence) => {
    expect(check(value, sentence)).toBeNull();
  });
});
