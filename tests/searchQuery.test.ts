// What the user typed into the search field, and where it is found.
import { describe, expect, it } from 'vitest';
import { normalise, normaliseWithPlaces } from '../src/shared/normalise.js';
import { markedRanges, matches, readQuery } from '../src/shared/searchQuery.js';

const terms = (input: string) => readQuery(input).terms;
const finds = (input: string, post: string) => matches(normalise(post), readQuery(input));
const marked = (post: string, input: string) => markedRanges(post, readQuery(input)).map(([a, b]) => post.slice(a, b));

describe('reading what the user typed', () => {
  it('takes words apart and normalises them', () => {
    expect(terms('  Ёлка   İKİ ')).toEqual(['елка', 'iki']);
  });

  it('takes a phrase in any of the quotation marks as it stands', () => {
    for (const phrase of ['"a  b"', '“a b”', '«a b»', '„a b“', '„a b”', '»a b«']) {
      expect(terms(`c ${phrase} d`)).toEqual(['c', 'a b', 'd']);
    }
  });

  it('reads an unclosed quotation mark as words', () => {
    expect(terms('"a b')).toEqual(['a', 'b']);
    expect(terms('a” b «c')).toEqual(['a', 'b', 'c']);
  });

  it('is no search when there is nothing but spaces or marks', () => {
    for (const input of ['', '   ', '""', '«  »', '"', '‏ َ', '“‌”']) expect(terms(input)).toEqual([]);
  });

  it('keeps a mark that is not a quotation mark, such as an apostrophe', () => {
    expect(terms("м’яч 100%")).toEqual(["м'яч", '100%']);
  });
});

describe('finding', () => {
  it('needs every word, anywhere and in any order, also a part of one', () => {
    expect(finds('cat black', 'The blackest of cats')).toBe(true);
    expect(finds('cat dog', 'The blackest of cats')).toBe(false);
    expect(finds('"black cat"', 'a black, then a cat')).toBe(false);
    expect(finds('"black cat"', 'a BLACK\ncat')).toBe(true);
  });

  it('finds everything when there is no search', () => {
    expect(finds('  ', '')).toBe(true);
  });

  it('takes a space in a Persian word for two words, so that all three spellings are found', () => {
    for (const post of ['می‌روم', 'میروم', 'می روم']) expect(finds('می روم', post)).toBe(true);
    expect(finds('می‌روم', 'میروم')).toBe(true);
    expect(finds('میروم', 'می روم')).toBe(false);
  });

  it('takes signs of regular expressions and of SQL as they are', () => {
    expect(finds('a.c', 'abc')).toBe(false);
    expect(finds('%', 'abc')).toBe(false);
    expect(finds("'; drop table x; --", "so '; drop table x; -- it is")).toBe(true);
  });

  it('finds emoji', () => {
    expect(finds('👍', 'good 👍🏽')).toBe(true);
    expect(finds('👨‍👩‍👧', '👨 👩 👧')).toBe(false);
  });
});

describe('marking', () => {
  it('marks every place of every word in the original', () => {
    expect(marked('Ёлка и ёлки, ELKA', 'елк')).toEqual(['Ёлк', 'ёлк']);
    expect(marked('two one two', 'one two')).toEqual(['two', 'one', 'two']);
  });

  it('joins places that overlap or touch', () => {
    expect(marked('banana', 'ana nan')).toEqual(['anana']);
  });

  it('marks whole signs as a reader sees them', () => {
    expect(marked('ok 👍🏽!', '👍')).toEqual(['👍🏽']);
    expect(marked('a 🏳️‍🌈 b', '🌈')).toEqual(['🏳️‍🌈']);
    expect(marked('مُحَمَّد', 'محم')).toEqual(['مُحَمَّ']);
  });

  it('marks nothing without a search', () => {
    expect(marked('abc', ' ')).toEqual([]);
  });
});

/** Words no one of which is part of another, each with spellings a search counts as the same. */
const WORDS = [
  ['река', 'РЕКА', 'ре­ка'],
  ['мёд', 'мед', 'МЁД'],
  ['йод', 'ЙОД', 'йод'],
  ['canción', 'CANCION', 'can‌ción'],
  ['kırmızı', 'KİRMİZİ', 'kirmizi'],
  ['کتابی', 'كتابي', 'كَتـابى', '‏کت‌ابی'],
  ['۱۴۰۴', '1404', '١٤٠٤'],
  ['👨‍👩‍👧', '👨‍👩‍👧️'],
  ['𝐳𝐞𝐛𝐫𝐚', 'ZEBRA'],
];

/** The same numbers on every run. */
function random(seed: number) {
  return (below: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
}

describe('on generated text', () => {
  it('finds exactly the posts that hold the word, and marks it there', { timeout: 30_000 }, () => {
    const next = random(7);
    const between = [' ', '  ', '\n', ', ', ' — ', '. 😀 ', ' ‏', '! 👩🏿‍🚀 '];
    const posts = Array.from({ length: 120 }, () => {
      const used = Array.from({ length: next(5) }, () => next(WORDS.length));
      const text = used.map((w) => WORDS[w]![next(WORDS[w]!.length)]! + between[next(between.length)]!).join('');
      return { used: new Set(used), text };
    });
    for (const [w, spellings] of WORDS.entries()) {
      for (const spelling of spellings) {
        const query = readQuery(spelling);
        for (const post of posts) {
          const hit = matches(normalise(post.text), query);
          expect(hit, `${spelling} in ${post.text}`).toBe(post.used.has(w));
          const ranges = markedRanges(post.text, query);
          expect(ranges.length > 0).toBe(hit);
          for (const [a, b] of ranges) expect(normalise(post.text.slice(a, b))).toContain(query.terms[0]!);
        }
      }
    }
  });

  it('has a way back from every place, whatever the characters', () => {
    const next = random(11);
    const pieces = [...WORDS.flat(), ' ', '\n', '‍', 'َ', '̆', 'ﷺ', 'ﹰ', 'ﬁ', '½', '🇺🇦', '’', '´', 'が'];
    for (let n = 0; n < 500; n++) {
      const text = Array.from({ length: next(12) }, () => pieces[next(pieces.length)]!).join('');
      const places = normaliseWithPlaces(text);
      expect(places.text).toBe(normalise(text));
      let last = 0;
      for (let i = 0; i < places.text.length; i++) {
        const [a, b] = places.original(i, i + 1);
        expect(a >= 0 && b > a && b <= text.length && a >= last, JSON.stringify(text)).toBe(true);
        last = a;
      }
    }
  });
});
