// The way back from a place in a normalised text to the place in the original.
import { describe, expect, it } from 'vitest';
import { normalise, normaliseWithPlaces } from '../src/shared/normalise.js';

/** What of `original` stands where `word` is in its normalised text. */
function found(original: string, word: string): string {
  const { text, original: place } = normaliseWithPlaces(original);
  const at = text.indexOf(normalise(word));
  expect(at).toBeGreaterThanOrEqual(0);
  const [start, end] = place(at, at + normalise(word).length);
  return original.slice(start, end);
}

describe('normaliseWithPlaces', () => {
  it('gives the same text as normalise', () => {
    const text = 'İKİ  Ё‌ё \n ۱۲ 👨‍👩‍👧 ﻻ  ';
    expect(normaliseWithPlaces(text).text).toBe(normalise(text));
  });

  it('gives the part of the original that was written differently', () => {
    expect(found('Say: CANCIÓN!', 'cancion')).toBe('CANCIÓN');
    expect(found('a مُحَمَّد b', 'محمد')).toBe('مُحَمَّد');
    expect(found('x می‌روم y', 'میروم')).toBe('می‌روم');
    expect(found('die Straße hier', 'STRASSE')).toBe('Straße');
    expect(found('one \n\n two', 'one two')).toBe('one \n\n two');
    expect(found('мой!', 'мой')).toBe('мой');
  });

  it('counts surrogate pairs right', () => {
    expect(found('👨‍👩‍👧 then 𝐁old word', 'bold')).toBe('𝐁old');
    expect(found('🇺🇦 ok 👍🏽 done', 'done')).toBe('done');
    expect(found('a 👨‍👩‍👧 b', '👨‍👩‍👧')).toBe('👨‍👩‍👧');
  });

  it('takes a whole ligature when the word starts inside it', () => {
    expect(found('aﻻb', 'اb')).toBe('ﻻb');
  });
});
