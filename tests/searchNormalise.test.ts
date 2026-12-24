// Normalising a text for a search. Characters that can't be told apart on screen are written as escapes.
import { describe, expect, it } from 'vitest';
import { normalise } from '../src/shared/normalise.js';

/** The spellings of one word, which a search must not tell apart. */
function same(...spellings: string[]) {
  const all = spellings.map(normalise);
  expect(all).toEqual(all.map(() => all[0]));
}

function different(a: string, b: string) {
  expect(normalise(a)).not.toBe(normalise(b));
}

describe('Latin, Spanish and Turkish', () => {
  it('ignores case and accents', () => {
    same('canción', 'CANCION', 'Canción', 'canción');
    same('año', 'ano', 'AÑO');
    same('güneş', 'GUNES');
    same('ﬁn', 'fin'); // the fi ligature
    same('ＡＢＣ１２３', 'abc123');
  });

  it('counts ß and the SS that capitals make of it as the same', () => {
    same('straße', 'STRASSE', 'STRAẞE', 'strasse');
  });

  it('counts İ, I, ı and i as the same', () => {
    same('İstanbul', 'Istanbul', 'ıstanbul', 'istanbul', 'İstanbul');
    same('KIRMIZI', 'kırmızı', 'kirmizi');
  });
});

describe('Russian and Ukrainian', () => {
  it('counts ё as е', () => {
    same('всё', 'все', 'ВСЁ', 'всё');
  });

  it('keeps й, ї and ґ as letters of their own, also written with a combining sign', () => {
    different('мой', 'мои');
    different('їх', 'іх');
    different('ґанок', 'ганок');
    same('мой', 'мой', 'МОЙ');
    same('їх', 'їх', 'ЇХ');
    expect(normalise('мой').includes(normalise('мои'))).toBe(false);
  });

  it('counts the apostrophes as the same', () => {
    same("м'яч", 'м’яч', 'мʼяч', 'м‘яч', 'м`яч', 'м´яч', 'м′яч');
  });
});

describe('Arabic and Persian', () => {
  it('counts the forms of yeh and kaf as the same', () => {
    same('كتابي', 'کتابی', 'ڪتابى');
  });

  it('counts alef with and without hamza or madda as the same', () => {
    same('ان', 'أن', 'إن', 'آن', 'ٱن', 'أن');
  });

  it('ignores vowel signs and the stretching sign', () => {
    same('محمد', 'مُحَمَّد', 'محـــمد');
  });

  it('reads presentation forms as their letters', () => {
    same('ﻻ', 'لا');
    same('ﮎﺠ', 'کج');
  });

  it('counts Persian and Arabic digits as Latin ones', () => {
    same('1404', '۱۴۰۴', '١٤٠٤');
  });

  it('finds a word with a joiner and without it', () => {
    same('می‌روم', 'میروم', 'مي‍روم');
    different('می روم', 'میروم');
  });
});

describe('invisible characters, spaces and emoji', () => {
  it('ignores direction marks and other invisible characters', () => {
    same('abc', 'a‏b­c', '﻿⁧abc⁩', 'ab⁠c');
  });

  it('reads every run of white space as one space', () => {
    same('a b', 'a  b', 'a\nb', 'a \n\t b', 'a b', 'a ‏ b', 'a‎\n b');
  });

  it('keeps emoji, joined ones apart from their parts side by side', () => {
    expect(normalise('ok 👨‍👩‍👧 ok')).toContain('👨‍👩‍👧');
    different('👨‍👩', '👨👩');
    same('❤️', '❤');
    expect(normalise('👍🏽').includes(normalise('👍'))).toBe(true);
    same('🏳️‍🌈', '🏳‍🌈');
  });

  it('leaves the marks that make another word in other scripts', () => {
    different('か', 'が');
    different('कम', 'काम');
  });
});
