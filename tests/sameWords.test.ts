import { describe, expect, it } from 'vitest';
import { findPassage } from './helpers/findPassage.js';

/**
 * A quote counts as verified only when its words can't mean something else than the post's (#127).
 * Three outcomes: the post's wording, a difference in form alone, and a nearly right passage that is
 * shown and not counted.
 */

/** What the check makes of a quote of a post. */
const outcome = (post: string, quote: string) => {
  const found = findPassage(post, quote);
  if (!found) return 'unverified';
  if (!found.verified) return 'changed';
  return found.readerQuote === null ? 'exact' : 'form';
};

describe('a quote with another meaning', () => {
  it.each([
    ['a negation lost in Persian, one letter', 'دیروز ماهیگیران گفتند که بندرگاه را نمی‌بندیم و می‌مانیم', 'دیروز ماهیگیران گفتند که بندرگاه را می‌بندیم و می‌مانیم'],
    ['a negation added in Persian', 'دیروز ماهیگیران گفتند که بندرگاه را می‌بندیم و می‌مانیم', 'دیروز ماهیگیران گفتند که بندرگاه را نمی‌بندیم و می‌مانیم'],
    ['a negation lost in Russian', 'Совет вчера не открыл гавань для рыбаков из города', 'Совет вчера открыл гавань для рыбаков из города'],
    ['a negation added in Russian', 'Совет вчера открыл гавань для рыбаков из города', 'Совет вчера не открыл гавань для рыбаков из города'],
    ['a negation lost in English', 'The council will not reopen the harbour this spring', 'The council will reopen the harbour this spring'],
    ['a negation added in English', 'The council will reopen the harbour this spring', 'The council will not reopen the harbour this spring'],
    ['un- lost', 'The harbour fees are unfair to the fishermen here', 'The harbour fees are fair to the fishermen here'],
    ['un- added', 'The harbour fees are fair to the fishermen here', 'The harbour fees are unfair to the fishermen here'],
    ['billion made million', 'The new harbour will cost about 3 billion in all', 'The new harbour will cost about 3 million in all'],
    ['another month', 'The harbour is closed to every boat until the end of June', 'The harbour is closed to every boat until the end of July'],
    ['another name', 'The harbour master Anna Berg signed the order yesterday', 'The harbour master Anna Borg signed the order yesterday'],
  ])('%s is shown with the post’s words and not verified', (_name, post, quote) => {
    expect(findPassage(post, quote)).toMatchObject({ quote: post, readerQuote: quote, verified: false });
  });
});

describe('a quote cut inside a word or a number', () => {
  it.each([
    ['5 from 25', 'We saw 25 boats leave the harbour', '5 boats leave'],
    ['possible from impossible', 'It is impossible to reopen the harbour', 'possible to reopen'],
    ['the end of a word', 'The harbours are closed', 'The harbour'],
    ['a sign', 'It fell to -5 degrees', '5 degrees'],
    ['a sign of another script', 'It fell to −۵ degrees', '۵ degrees'],
    ['a plus', 'The tide rose by +5 cm', '5 cm'],
    ['a decimal point', 'The tide rose by 2.5 metres', '5 metres'],
    ['a decimal point, the start', 'The tide rose by 2.5 metres', 'rose by 2'],
    ['a Persian decimal point', 'ارتفاع آب ۲٫۵ متر بود', '۵ متر بود'],
    ['a thousands comma', 'The council paid 1,250 dollars', '250 dollars'],
    ['a thousands space', 'Совет заплатил 1 250 рублей', '250 рублей'],
    ['a time', 'The ferry leaves at 12:30 today', '30 today'],
    ['a range', 'We saw 10–12 boats', '12 boats'],
    ['a number with letters', 'They ran 5km today', 'ran 5'],
    ['an apostrophe', "We don't know who left", 'We don'],
    ['an elision', 'They filled l’eau into jars', 'eau into jars'],
    ['a hyphen', 'They are an anti-government group', 'government group'],
    ['a Persian joiner', 'ما نمی‌خواهیم بندرگاه بسته شود', 'خواهیم بندرگاه بسته شود'],
    ['an underscore', 'Read more under #open_harbour today', 'harbour today'],
    ['a mark inside a word', 'الميناء المَدِّينة كبيرة', 'ينة كبيرة'],
    ['a number beside Chinese letters', '港口有25艘船', '5艘船'],
    ['a Latin word beside Thai letters', 'ท่าเรือ harbour เปิด', 'bour เปิด'],
  ])('is unverified: %s', (_name, post, quote) => {
    expect(findPassage(post, quote)).toBeNull();
  });

  it.each([
    ['emoji', 'The harbour is open🦀 all day', 'The harbour is open'],
    ['an emoji with a variation selector before it', 'Today ❤️harbour news', 'harbour news'],
    ['a hashtag, without its sign', 'Read #harbour news today', 'harbour news'],
    ['a mention', 'As @harbourmaster said today', 'harbourmaster said'],
    ['a currency', 'It costs $5 million now', '5 million'],
    ['a percent sign', 'Prices fell by 25% this year', 'fell by 25'],
    ['a sentence without a space', 'They left.Nobody came back', 'Nobody came back'],
    ['a dash between words', 'The harbour—closed all winter', 'closed all winter'],
    ['a year and a count', 'In 2024 300 boats left', '300 boats left'],
    ['a count after a decimal', 'at 1.5 250 boats left', '250 boats left'],
    ['a count after a name with a number', 'in room B12 300 people slept', '300 people slept'],
    ['quotation marks', "They call it the 'new' harbour", 'new'],
  ])('is whole: %s', (_name, post, quote) => {
    expect(outcome(post, quote)).toBe('exact');
  });

  it('takes the place where the same words stand as whole words', () => {
    const post = 'We saw 25 boats leave. Later 5 boats leave again.';
    expect(findPassage(post, '5 boats leave')).toMatchObject({ start: 29, end: 42, readerQuote: null, verified: true });
  });

  it.each([
    ['Chinese', '昨天渔民封锁了通往港口的道路。', '渔民封锁了'],
    ['Japanese', '昨日、漁師たちは港への道を封鎖しました。', '港への道を封鎖'],
    ['Thai', 'เมื่อวานชาวประมงปิดถนนไปท่าเรือ', 'ชาวประมงปิดถนน'],
    ['Chinese with a Latin word', '他们用iPhone拍了港口', '用iPhone拍'],
  ])('finds %s as before', (_name, post, quote) => {
    expect(outcome(post, quote)).toBe('exact');
  });
});

describe('a quote that differs in form alone', () => {
  it.each([
    ['Arabic yeh for Persian', 'شورای شهر بندرگاه را باز کرد', 'شوراي شهر بندرگاه را باز کرد'],
    ['alef maksura', 'وصل الصيادون إلى الميناء', 'وصل الصيادون إلي الميناء'],
    ['Arabic kaf', 'کتاب را خواند', 'كتاب را خواند'],
    ['teh marbuta', 'مدينة كبيرة', 'مدينه كبيره'],
    ['hamza carriers', 'أعلن المؤتمر إغلاق الجزئي', 'اعلن الموتمر اغلاق الجزيي'],
    ['ё', 'Всё ещё закрыт', 'Все еще закрыт'],
    ['vowel marks', 'وصل الصَّيَّادُونَ أمس', 'وصل الصيادون أمس'],
    ['an accent', 'The café is open', 'the cafe is open'],
    ['case', 'The Harbour Is Open Today', 'the harbour is open today'],
    ['a changed comma', 'First the tide, then the boats came', 'First the tide then the boats came'],
    ['punctuation', 'He said: "open" — and left.', 'He said open and left'],
    ['a space for a joiner', 'ما می‌خواهیم بمانیم', 'ما می خواهیم بمانیم'],
    ['nothing for a space, in Arabic script', 'ده کتاب ها آمدند', 'ده کتابها آمدند'],
    ['digits of another script, with a comma', 'شهر ۲۵۰ قایق دید، و رفت', 'شهر 250 قایق دید و رفت'],
  ])('is verified with the mark: %s', (_name, post, quote) => {
    const found = findPassage(post, quote);
    expect(found).toMatchObject({ readerQuote: quote, verified: true });
    expect(post.slice(found!.start, found!.end)).toBe(found!.quote);
  });

  // Not form: the difference can carry a meaning. Short quotes, so that none is shown as nearly right.
  it.each([
    ['alef with madda', 'آن روز', 'ان روز'],
    ['short i', 'мой дом', 'мои дом'],
    ['a Ukrainian letter', 'її дім', 'іі дім'],
    ['a Japanese voicing mark', 'がらす', 'からす'],
    ['a Thai tone mark', 'ปาเปิด', 'ป่าเปิด'],
    ['a space added', 'a notable change', 'a not able change'],
    ['a space left out', 'is not able to', 'is notable to'],
    ['a decimal point', 'rose 2.5 metres', 'rose 25 metres'],
    ['a decimal comma for a point', 'rose 2.5 metres', 'rose 2,5 metres'],
    ['a thousands comma', 'paid 1,000 now', 'paid 1000 now'],
    ['a minus', 'fell to -3 here', 'fell to 3 here'],
    ['a minus added', 'fell to 3 here', 'fell to -3 here'],
    ['two numbers joined', 'در ۲۵ ۳۰ روز', 'در ۲۵۳۰ روز'],
    ['a percent sign', 'up 5% today', 'up 5 today'],
    ['an apostrophe', 'we’re here now', 'were here now'],
    ['a hyphen inside a word', 'they re-sign today', 'they resign today'],
    ['two words joined by a lost comma', 'now,here we go', 'nowhere we go'],
  ])('is not form: %s', (_name, post, quote) => {
    expect(findPassage(post, quote)).toBeNull();
  });

  it('takes a joiner left out for the post’s wording, as before', () => {
    expect(outcome('ما می‌خواهیم بمانیم', 'ما میخواهیم بمانیم')).toBe('exact');
  });

  it('keeps the post’s punctuation at an end where the reader had some', () => {
    expect(findPassage('He said «We stay» today', 'he said "we stay"')?.quote).toBe('He said «We stay»');
    expect(findPassage('Is the harbour open? Yes', 'is the harbour open.')?.quote).toBe('Is the harbour open?');
    expect(findPassage('Is the harbour open? Yes', 'is the harbour open')?.quote).toBe('Is the harbour open');
  });

  it('is not taken when the same form stands at two places', () => {
    expect(findPassage('کتاب من و کتاب تو', 'كتاب')).toBeNull();
    expect(findPassage('The Tide. the tide.', 'THE TIDE')).toBeNull();
  });

  it('takes the one place that is whole', () => {
    expect(findPassage('Tideway and the Tide', 'the tide')).toMatchObject({ quote: 'the Tide', verified: true });
    expect(findPassage('The harbours, then the Harbour', 'THE HARBOUR')).toMatchObject({ quote: 'the Harbour', verified: true });
  });
});
