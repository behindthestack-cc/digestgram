import { describe, expect, it } from 'vitest';
import { findPassage as find } from './helpers/findPassage.js';

/**
 * A quote with a slip of the reader's pen (#117): the closest passage of the post is taken when at
 * least 90 % is the same, it begins and ends at whole words, the quote has 20 characters, there is
 * only one such place and the numbers are the same. The generated cases are compared with a plain,
 * slow search written another way.
 */

describe('a quote that is nearly right', () => {
  it.each([
    ['a changed letter', 'the fishermen of the harbour blocked the road', 'the fishermen of the harbour blocked the raod'],
    ['a dropped letter', 'the fishermen of the harbour blocked the road', 'the fisherman of the harbour blocked th road'],
    ['an added letter', 'the fishermen of the harbour blocked the road', 'the fishermen of the harbours blocked the road'],
  ])('takes the post’s words for %s', (_name, passage, quote) => {
    const post = `Last night ${passage} to the city.`;
    const found = find(post, quote);
    expect(found).toEqual({ quote: passage, start: 11, end: 11 + passage.length, readerQuote: quote, verified: false });
  });

  it('leaves a quote that is there as it is, with nothing kept beside it', () => {
    const post = 'Last night the fishermen of the harbour blocked the road.';
    expect(find(post, '«the fishermen of the harbour»')).toEqual({ quote: 'the fishermen of the harbour', start: 11, end: 39, readerQuote: null, verified: true });
  });

  // 20 characters, and two of them changed: exactly 90 %.
  const twenty = 'seven boats left now';

  it('takes a quote of 20 characters that is 90 % the same, and none that is less', () => {
    expect(twenty).toHaveLength(20);
    const post = `Today ${twenty} for sea.`;
    expect(find(post, 'seven bouts lefd now')?.quote).toBe(twenty);
    expect(find(post, 'sevan bouts lefd now')).toBeNull();
  });

  it('takes no quote of 19 characters', () => {
    const nineteen = 'seven boats left no';
    expect(nineteen).toHaveLength(19);
    expect(find(`Today ${nineteen} more.`, 'seven bouts left no')).toBeNull();
  });

  it('counts 90 % of the longer of the two', () => {
    const passage = 'the quiet harbour sleeps tonig';
    const post = `Here ${passage} again.`;
    // 3 of 30 missing is exactly 90 %; 3 of 29 is 89.7 %.
    expect(find(post, 'the quiet harbor slep tonig')?.quote).toBe(passage);
    expect(find('Here the quiet harbour sleep tonig again.', 'the quit harbor slep tonig')).toBeNull();
  });

  it('takes none when two places are equally close', () => {
    const post = 'The mayor promised a new bridge. Later the mayor promised a new bridge!';
    expect(find(post, 'the mayor promised a new brige')).toBeNull();
    expect(find('The mayor promised a new bridge. Nothing else.', 'the mayor promised a new brige')?.quote).toBe('The mayor promised a new bridge');
  });

  it('takes none when a second place reaches 90 % too, though one is closer', () => {
    const post = 'The mayor promised a new bridge. Later the mayer promised a new bridge.';
    expect(find(post, 'the mayor promised a new brigde')).toBeNull();
  });

  it.each([
    ['Latin', 'the council paid 250 dollars to the port', 'the council paid 350 dollars to the port'],
    ['Persian', 'شورای شهر ۲۵۰ میلیون به بندرگاه پرداخت', 'شورای شهر ۳۵۰ میلیون به بندرگاه پرداخت'],
    ['Arabic', 'دفع مجلس المدينة ٢٥٠ مليونا إلى الميناء', 'دفع مجلس المدينة ٣٥٠ مليونا إلى الميناء'],
    ['a number that lost its point', 'the tide rose by 1.5 metres last night', 'the tide rose by 15 metres last night'],
    ['a number that lost its minus', 'the water in the harbour fell to -5 degrees', 'the water in the harbour fell to 5 degrees'],
    ['a fraction', 'the council takes ½ of the harbour fees', 'the council takes ¼ of the harbour fees'],
    ['an exponent', 'the new harbour takes 30 km² of the coast', 'the new harbour takes 30 km³ of the coast'],
    ['a number that is left out', 'we saw 40 boats leave the harbour this morning', 'we saw boats leave the harbour this morning'],
    ['a number that is added', 'we saw the boats leave the harbour this morning', 'we saw the 40 boats leave the harbour this morning'],
  ])('keeps a quote that differs in a number unverified: %s', (_name, passage, quote) => {
    expect(find(passage, quote)).toBeNull();
  });

  it('takes the same number written with another script’s digits', () => {
    const passage = 'شورای شهر ۲۵۰ میلیون به بندرگاه پرداخت کرد و رفت';
    expect(find(passage, 'شورای شهر 250 میلیون به بندرگاه پرداخت کرد و رفت')?.quote).toBe(passage);
  });

  it('takes a number after a hyphen or a dash that is no minus', () => {
    const passage = 'on 10-12 May the COVID-19 ward – 40 beds – was closed';
    expect(find(passage, 'on 10–12 May the COVID 19 ward - 40 beds - was closd')?.quote).toBe(passage);
  });

  it('ends at a whole word', () => {
    const post = 'They say the lighthouse keeper left yesterday evening.';
    // Cutting "evening" would match better; the whole word is taken.
    expect(find(post, 'the lighthouse keper left yesterday eveni')?.quote).toBe('the lighthouse keeper left yesterday evening');
  });

  it('takes a long quote with many slips, and none of a post that repeats one word', () => {
    const passage = Array.from({ length: 245 }, (_, i) => `word${'abcdefghij'[i % 10]}${'klmnopqrst'[Math.floor(i / 10) % 10]}${'uvwxyz'[Math.floor(i / 100)]}`).join(' ');
    const quote = passage.replace(/worda/g, 'wrda');
    expect(quote.length).toBeGreaterThan(1900);
    expect(find(`Before. ${passage}. After.`, quote)?.quote).toBe(passage);
    expect(find('tide '.repeat(800), `${'tide '.repeat(390)}tda`)).toBeNull();
  });

  it('leaves out punctuation that the reader didn’t write', () => {
    const post = 'They said the lighthouse keeper left, and went home.';
    expect(find(post, 'the lighthouse keeper leaft.')?.quote).toBe('the lighthouse keeper left');
  });

  it('takes a post in which the words are written with a joiner, and keeps them whole', () => {
    const post = 'دیروز ماهیگیران می‌خواهند که راه بندرگاه باز شود.';
    const found = find(post, 'ماهیگیران میخواهند که راه بندگاه باز شود');
    expect(found?.quote).toBe('ماهیگیران می‌خواهند که راه بندرگاه باز شود');
  });
});
