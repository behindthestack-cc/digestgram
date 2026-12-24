import { describe, expect, it } from 'vitest';
import { truncate } from '../src/server/util.js';

/** A surrogate without its partner: with the `u` flag, a whole emoji does not match. */
const loneSurrogate = /\p{Surrogate}/u;

describe('truncate', () => {
  it('returns a text that fits unchanged', () => {
    expect(truncate('abc', 3)).toBe('abc');
    expect(truncate('ab😀', 4)).toBe('ab😀');
  });

  it('cuts a longer text to the limit, ellipsis included', () => {
    expect(truncate('abcdef', 4)).toBe('abc…');
  });

  it('never splits an emoji at the cut (#58)', () => {
    // The emoji is two UTF-16 code units, at 3 and 4: a cut after four units falls inside it.
    const cut = truncate('abc😀def', 5);
    expect(cut).toBe('abc…');
    expect(cut).not.toMatch(loneSurrogate);
  });

  it('keeps an emoji that ends exactly at the cut', () => {
    expect(truncate('ab😀def', 5)).toBe('ab😀…');
  });

  it('is well-formed at every limit of an emoji-only text', () => {
    const text = '😀🚩🇪🇺👩‍👩‍👧';
    for (let max = 0; max <= text.length; max++) expect(truncate(text, max)).not.toMatch(loneSurrogate);
  });
});
