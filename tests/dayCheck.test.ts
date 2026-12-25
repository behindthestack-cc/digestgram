import { describe, expect, it } from 'vitest';
import { checkDay } from '../src/server/days/check.js';
import { checkedForRequest } from '../src/server/days/findings.js';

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

  it('another year than the one the post gives with the day', () => {
    const mark = check('2026-12-05 (5 December)', 'Held since 5 December 2019.');
    expect(mark).toMatchObject({ rule: 'year', expected: ['2019-12-05'], short: 'the post says 5 Dec 2019' });
    expect(check('2026-12-05 (5 December 2019)', 'Held since 5 December 2019.')!.long).toBe('The day doesn’t fit the post: it says 5 December 2019.');
  });

  it('a month that is wrong, also where the post names the year elsewhere', () => {
    expect(check('2026-11-26 (۵ دی)', 'در ۵ دی رخ داد', undefined, 'سال ۱۴۰۵ و 2026. در ۵ دی رخ داد')).toMatchObject({ rule: 'converted' });
  });

  it('a weekday behind the day', () => {
    expect(check('2026-12-23', 'It fell on 23 December (Tuesday).')).toMatchObject({ rule: 'weekday', words: '23 December (Tuesday)' });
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

describe('a year that the post gives in another way', () => {
  it.each([
    ['last year', '2025-12-05 (5 December)', 'On 5 December last year the mine flooded.'],
    ['last year, without a bracket', '2025-12-05', 'On 5 December last year the mine flooded.'],
    ['last year, in Persian', '2025-12-26 (۵ دی)', '۵ دی سال گذشته اعتصاب آغاز شد.'],
    ['last year, in Russian', '2025-12-05 (5 декабря)', '5 декабря прошлого года шахту затопило.'],
    ['last year, in Arabic', '2025-12-05 (5 ديسمبر)', 'في 5 ديسمبر من العام الماضي بدأ الإضراب.'],
    ['some years ago', '2024-12-05 (5 December)', 'Two years ago, on 5 December, the mine flooded.'],
    ['a year before the words', '2019-12-05 (5 December)', 'In 2019, on 5 December, the bridge fell.'],
    ['a year behind a comma, long ago', '1890-12-05', 'Founded on December 5, 1890, the port grew.'],
    ['the weekday of that year', '2025-12-22 (Monday, 22 December)', 'The raid was on Monday, 22 December.'],
  ])('%s', (_, value, sentence) => {
    expect(check(value, sentence)).toBeNull();
  });

  it.each([
    ['in another sentence', 'A look back at 2019. '],
    ['of the Iranian calendar', 'مرور سال ۱۳۹۸. '],
    ['of the Iranian calendar in two digits', 'آذر ۹۸ را به یاد بیاورید. '],
  ])('%s', (_, before) => {
    const quote = 'On 5 December the bridge fell.';
    expect(check('2019-12-05 (5 December)', quote, undefined, before + quote)).toBeNull();
    expect(check('2018-12-05 (5 December)', quote, undefined, before + quote)).not.toBeNull();
  });

  it('with another day of the same time, but not with one of another time', () => {
    const quote = 'On 5 December the bridge fell.';
    const among = (day: string, dated: string) => check(`${day} (5 December)`, quote, undefined, `${dated} ${quote}`);
    expect(among('2019-12-05', 'The rain began on 3 November 2019.')).toBeNull();
    expect(among('2019-12-05', 'It was rebuilt by 20 December 2019.')).toBeNull();
    // 9 Esfand 1404 is in the Iranian year of the wrong day, and three months behind it.
    expect(among('2025-12-05', 'The war began on ۹ اسفند ۱۴۰۴.')).toMatchObject({ rule: 'year' });
  });

  it('is next year', () => {
    expect(check('2027-12-05 (5 December)', 'The vote is set for 5 December next year.', '2026-03-01T10:00:00Z')).toBeNull();
  });

  it('beside the same day of this year', () => {
    const sentence = 'On 5 December, as on 5 December 2019, crowds met.';
    for (const day of ['2026-12-05', '2019-12-05']) {
      expect(check(`${day} (5 December)`, sentence)).toBeNull();
      expect(check(day, sentence)).toBeNull();
      expect(check(`${day} (5 December)`, 'مانند ۵ دسامبر ۲۰۱۹، در ۵ دسامبر جمع شدند.')).toBeNull();
    }
    expect(check('2018-12-05 (5 December)', sentence)).not.toBeNull();
  });

  it('on the anniversary itself, where the model gave no words', () => {
    expect(check('2026-12-05', 'The dead of 5 December 2019 were remembered today.', '2026-12-05T18:00:00Z')).toBeNull();
  });
});

describe('when the post can be read in two ways, nothing is marked', () => {
  it.each([
    ['a weekday that only the model wrote', '2026-12-23 Tuesday (23 December)', 'The raid was on 23 December.'],
    ['a weekday that belongs to the next day', '2027-01-05', 'Rallies on 5 January, Friday 8 January and later.'],
    ['a weekday that belongs to the next word', '2027-01-05', 'After the raid of 5 January, Friday prayers were stopped.'],
    ['a day counted from the one that is named', '2027-02-05', 'Arrested on 5 January, he will be freed a month later.'],
    ['a round number of people behind the day', '2026-12-05', 'On December 5, 2000 people marched.'],
    ['a round number of people behind a Persian day', '2026-12-26 (۵ دی)', 'در ۵ دی ۱۴۰۰ نفر بازداشت شدند.'],
    ['a day of the lunar calendar in digits', '2026-12-15 (1448/07/05)', 'التاريخ 1448/07/05'],
    ['a day of the lunar calendar in digits, day first', '2026-12-15', 'بتاريخ 5/7/1448'],
    ['Iranian day and month in Latin digits', '2026-12-26 (5/10)', 'تجمع در 5/10 برگزار شد'],
    ['a day of the Iranian calendar as the value', '1405-10-05 (۵ دی)', 'تجمع ۵ دی برگزار شد'],
    ['a bracket that is a part of another number', '2025-12-05 (5 December)', 'It fell on 15 December.'],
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

describe('what a request is given of a finding with a wrong day', () => {
  const quote = 'The dock workers began their strike on 22 December.';
  const given = (values: string[], translation: string, of = quote) =>
    checkedForRequest(values.map((value) => ({ value })), translation, { quote: of, verified: true, source: { text: of, date: posted('2026-12-28T10:00:00Z') } });

  it('has the post’s words wherever the day was written, in digits or in words', () => {
    const { values, translation } = given(
      ['2025-12-22 (22 December)', 'A strike, from 2025-12-22 to 2025-12-24, at the docks', 'the docks'],
      'The strike began on December 22, 2025 (22.12.2025).',
    );
    expect(values).toEqual([{ value: '22 December', postsWords: true }, { value: 'A strike, from 22 December to 2025-12-24, at the docks' }, { value: 'the docks' }]);
    expect(translation).toBe('The strike began on 22 December (22 December).');
  });

  it('has no wrongly converted day without its year either', () => {
    const { translation } = given(['2026-11-26 (۵ دی)'], 'They gathered on 26 November, not on 27 November.', 'در ۵ دی جمع شدند، نه ۶ دی');
    expect(translation).toBe('They gathered on ۵ دی, not on 27 November.');
  });

  it('takes the post’s words as they are, whatever signs are in them', () => {
    expect(given(['From 2025-12-22 ($& 22 December) on'], '', 'It began $& 22 December.').values[0]!.value).not.toContain('2025');
  });

  it('is what it was where no day is wrong', () => {
    const values = [{ value: '2026-12-22 (22 December)' }];
    expect(checkedForRequest(values, 'On 22 December 2026', { quote, verified: true, source: { text: quote, date: posted('2026-12-28T10:00:00Z') } })).toEqual({ values, translation: 'On 22 December 2026' });
  });
});

describe('a day in a comment', () => {
  /** A comment of 10 February 2026 with this sentence, under or in answer to what is given. */
  const comment = (value: string, sentence: string, under: { text: string; at: string }[]) =>
    checkDay({ value, quote: sentence, text: sentence, date: posted('2026-02-10T10:00:00Z'), under: under.map(({ text, at }) => ({ text, date: posted(at) })) });
  const post = { text: 'The harbour wall broke.', at: '2024-10-06T10:00:00Z' };

  it('is compared with the comment and the day it was written', () => {
    expect(comment('2019-10-05 (5 October)', 'I was there on 5 October.', [post])!.long).toBe(
      'The day doesn’t fit the comment: it says 5 October without a year. Around the day of the comment that is 5 October 2025 or 5 October 2026.',
    );
    expect(comment('2025-10-05 (5 October)', 'I was there on 5 October.', [post])).toBeNull();
    expect(comment('2026-02-09 (yesterday)', 'It broke yesterday.', [post])).toBeNull();
  });

  it('can be one around the day of the post it stands under, however much later it was written', () => {
    expect(comment('2024-10-05 (5 October)', 'I was there on 5 October.', [post])).toBeNull();
    expect(comment('2024-10-05', 'I was there on 5 October.', [post])).toBeNull();
    expect(comment('2024-12-25 (۵ دی)', 'من هم ۵ دی آنجا بودم', [{ ...post, at: '2024-12-27T10:00:00Z' }])).toBeNull();
  });

  it('can be of a year that only the post or the comment it answers names', () => {
    expect(comment('2018-10-05 (5 October)', 'It was on 5 October.', [{ ...post, text: 'The storm of 2018.' }])).toBeNull();
    expect(comment('2018-10-05 (5 October)', 'Yes, on 5 October.', [post, { text: 'That was in 2018, wasn’t it?', at: '2026-02-09T10:00:00Z' }])).toBeNull();
  });
});
