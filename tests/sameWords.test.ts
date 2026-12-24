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
    ['was made would be, in German', 'Der alte Hafen wurde im Winter geschlossen', 'Der alte Hafen würde im Winter geschlossen'],
    ['I made he, in Spanish', 'Ayer hablo con los pescadores del puerto', 'Ayer habló con los pescadores del puerto'],
    ['never made when, in Greek', 'Το λιμάνι ποτέ δεν άνοιξε για τα πλοία', 'Το λιμάνι πότε δεν άνοιξε για τα πλοία'],
    ['was killed made killed, in Arabic', 'قُتِلَ الصياد أمس في الميناء القديم', 'قَتَلَ الصياد أمس في الميناء القديم'],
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
    ['a thousands comma in Persian', 'مبلغ ۱،۲۵۰ دلار بود', '۲۵۰ دلار بود'],
    ['a separator behind an invisible mark', 'مبلغ ۱\u200f٬۲۵۰ دلار بود', '۲۵۰ دلار بود'],
    ['a minus after a Chinese letter', '气温-5度', '5度'],
    ['a minus over a currency sign', 'They lost -$5 million', '$5 million'],
    ['a range with a long dash', 'Видели 10—12 лодок', '12 лодок'],
    ['a range with a tilde', '看到10~12艘船', '12艘船'],
    ['a fraction', 'It is 1⁄2 metre deep', '2 metre deep'],
    ['a size', 'A net of 3×5 metres', '5 metres'],
    ['a time in full width', '船12：30开', '30开'],
    ['a decimal in full width', '深２．５米', '５米'],
    ['thousands in full width', '付１，２５０元', '２５０元'],
    ['a number in Chinese numerals', '港口有二十五艘船', '五艘船'],
    ['digits with a Chinese numeral', '港口有25万艘船', '港口有25'],
    ['a Hebrew abbreviation', 'אמר צה״ל היום', 'אמר צה'],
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
    ['a count after a Chinese comma', '2021，300艘船离开', '300艘船'],
    ['a Chinese numeral after a word', '统一港口', '统一'],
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
    ['a stress in Russian', 'Старый за́мок закрыт', 'старый замок закрыт'],
    ['a dotted capital in Turkish', 'İskele açık', 'iskele açık'],
    ['another dash in a range', 'We saw 10–12 boats', 'we saw 10-12 boats'],
    ['another dash in a word', 'An anti‑war group', 'an anti-war group'],
    ['a percent sign in another width', '上涨5％，今天', '上涨5%、今天'],
    ['an emoji left out', 'The harbour 🦀 is open', 'The harbour is open'],
    ['an emoji without spaces left out', 'The harbour🦀is open', 'The harbour is open'],
    ['an emoji left out in Chinese', '今天🦀港口关闭', '今天港口关闭'],
    ['a flag left out', 'The harbour 🇳🇴 is open', 'The harbour is open'],
    ['a joined emoji left out', 'The harbour 👩‍👩‍👧 is open', 'The harbour is open'],
    ['a skin tone left out', 'The harbour 👍🏽 is open', 'The harbour 👍 is open'],
    ['one of two emoji left out', 'The harbour 🦀🐟 is open', 'The harbour 🐟 is open'],
    ['an emoji left out beside a number', 'We saw 5 🦀 today', 'We saw 5 today'],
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
    ['an accent', 'the café is', 'the cafe is'],
    ['a tone in Vietnamese', 'ma trên tàu', 'má trên tàu'],
    ['a letter with an accent in Macedonian', 'ќе дојде', 'ке дојде'],
    ['a line through a word', 'c̶l̶o̶s̶e̶d̶ now', 'closed now'],
    ['a letter that looks the same', 'the port is', 'the pоrt is'],
    ['a minus with a space', 'fell to - 3 here', 'fell to 3 here'],
    ['a minus over a currency sign', 'lost -$3 here', 'lost $3 here'],
    ['a minus after a Chinese letter', '气温-5度', '气温、5度'],
    ['a minus after a Persian letter', 'دما-۵ شد', 'دما ۵ شد'],
    ['a minus in full width', '气温－5度', '气温5度'],
    ['a percent sign in full width', '上涨5％今天', '上涨5今天'],
    ['minutes for seconds', 'about 5′ long', 'about 5″ long'],
    ['a fraction made a range', '3 / 5 members', '3 - 5 members'],
    ['a list made one number', 'in 1, 250 here', 'in 1 250 here'],
    ['a lost comma that joins, in Chinese', '不，可以进港', '不可以进港'],
    ['an emoji added', 'the port is', 'the 🦀 port is'],
    ['an emoji added at the end', 'the port is', 'the port is 🦀'],
    ['an emoji for another', 'the 🦀 port is', 'the 🐟 port is'],
    ['an emoji moved', 'the 🦀 port is', 'the port 🦀 is'],
    ['another flag', 'the 🇳🇴 port is', 'the 🇸🇪 port is'],
    ['half a flag', 'the 🇳🇴 port is', 'the 🇳 port is'],
    ['a skin tone added', 'the 👍 port is', 'the 👍🏽 port is'],
    ['another skin tone', 'the 👍🏿 port is', 'the 👍🏽 port is'],
    ['one of a joined emoji', 'the 👩‍👩‍👧 port is', 'the 👩 port is'],
    ['an emoji inside a word left out', 'the har🦀bour is', 'the harbour is'],
    ['an emoji between two numbers left out', 'saw 1 🦀 250 now', 'saw 1 250 now'],
    ['a number as an emoji left out', 'a 1️⃣ port b', 'a port b'],
    ['ten as an emoji left out', 'saw 🔟 boats', 'saw boats'],
    ['a minus as an emoji left out', 'fell ➖5 here', 'fell 5 here'],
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

  it.each([
    ['He said «we stay».', 'We stay.', '«we stay»'],
    ['He said «we stay» now', 'he said we stay', 'He said «we stay»'],
    ['He said (we stay).', 'We stay.', '(we stay)'],
    ['Il dit « non » hier', '« NON»', 'non'],
    ['«We stay», he said «no».', 'we stay he said no.', '«We stay», he said «no»'],
    ['Open‼️ Now', 'OPEN‼', 'Open‼️'],
    ['They left.«No» he said', 'NO', 'No'],
  ])('keeps marks in pairs: %s', (post, quote, shown) => {
    expect(findPassage(post, quote)?.quote).toBe(shown);
  });

  it('shows the emoji of the post between the words and where the reader had it at an end', () => {
    expect(findPassage('Look: 🦀 The port, 🐟 today! 👍🏽 More', '🦀 the port today 👍')?.quote).toBe('🦀 The port, 🐟 today! 👍🏽');
    expect(findPassage('Look: 🦀 The port, 🐟 today! 👍🏽 More', 'the port today')?.quote).toBe('The port, 🐟 today');
  });

  it('takes the one place that has the quote’s emoji', () => {
    expect(findPassage('The tide 👎 and the Tide 👍', 'THE TIDE 👍')?.quote).toBe('the Tide 👍');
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
