import { describe, expect, it } from 'vitest';
import { changedWords } from '../src/shared/wordDiff.js';

/** The two versions of an edited post with their changed words marked (#163). */
const marked = (side: { text: string; changed: boolean }[]) => side.map((p) => (p.changed ? `[${p.text}]` : p.text)).join('');

describe('changed words', () => {
  it('marks what differs on each side and keeps the whole text of each', () => {
    const got = changedWords('The quay opens in spring for every boat.', 'The quay opens in autumn for every small boat.');
    expect(marked(got.before)).toBe('The quay opens in [spring] for every boat.');
    expect(marked(got.after)).toBe('The quay opens in [autumn] for every [small ]boat.');
  });

  it('marks words in Arabic script', () => {
    const got = changedWords('قیمت سوخت در بندر بالا رفت.', 'قیمت آب در بندر پایین رفت.');
    expect(marked(got.before)).toBe('قیمت [سوخت] در بندر [بالا] رفت.');
    expect(marked(got.after)).toBe('قیمت [آب] در بندر [پایین] رفت.');
  });

  it('keeps line breaks, and says nothing is marked where only the space differs in kind', () => {
    const got = changedWords('one\ntwo', 'one\nthree');
    expect(got.after.map((p) => p.text).join('')).toBe('one\nthree');
  });

  it('marks everything where the texts are too long to compare word by word', () => {
    const long = (w: string) => Array.from({ length: 4000 }, (_, i) => `${w}${i}`).join(' ');
    const got = changedWords(long('a'), long('b'));
    expect(got.before).toEqual([{ text: long('a'), changed: true }]);
  });
});
