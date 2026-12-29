import { describe, expect, it } from 'vitest';
import { checkWords, searchTerm, uniqueWords } from '../../src/server/scopeCheck/words.js';

/** The check by code of the search words a model suggested (#146). */

describe('suggested search words', () => {
  it('are trimmed, without empty ones and without doubles after normalising', () => {
    expect(checkWords([' Harbour ', '', '   ', 'harbour', 'HÁRBOUR', 'sea wall', 7, null])).toEqual(['Harbour', 'sea wall']);
  });

  it('keeps words of other scripts as people write them, with one form of each letter', () => {
    // Arabic and Persian yeh and kaf count as the same letter, as do е and ё.
    expect(checkWords(['کشتی', 'كشتي', 'Причал', 'причал', 'ميناء', 'آب'])).toEqual(['کشتی', 'Причал', 'ميناء', 'آب']);
  });

  it('drops words that are too short to mean something in their script', () => {
    expect(checkWords(['ab', 'по', 'sea', 'мол', 'آب', 'و', '港口', '港'])).toEqual(['sea', 'мол', 'آب', '港口']);
  });

  it('keeps characters that mean something in a search as ordinary letters', () => {
    const words = ['100%', 'net_fee', '"quay"', 'fish*', 'e-boat', '(mole)'];
    expect(checkWords(words)).toEqual(words);
    expect(words.map(searchTerm)).toEqual(['100%', 'net_fee', '"quay"', 'fish*', 'e-boat', '(mole)']);
  });

  it('takes control and direction characters out and at most 40 words', () => {
    expect(checkWords(['har‮bour\nwall'])).toEqual(['harbour wall']);
    expect(checkWords(Array.from({ length: 60 }, (_, i) => `word ${i}`))).toHaveLength(40);
  });
});

describe('search words, cut at a number', () => {
  it('are no more than that number', () => {
    expect(uniqueWords(['harbour', 'quay', 'mole'], 2)).toEqual(['harbour', 'quay']);
  });
});
