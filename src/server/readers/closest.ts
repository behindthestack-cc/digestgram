// A quote with a slip of the reader's pen (#117): when it isn't in its post word for word, the closest
// passage of that post is looked for, and the post's own words are what is shown. No field of the
// model's answer has a say in it. The check of quote.ts stays as it is and comes first.
//
// Both work in the same compared form. A passage is taken when all of this holds:
// - At least 90 % is the same: 1 - d / L is at least 0.9, where d is the number of characters of the
//   compared form (code points) that have to be inserted, dropped or changed to make the quote of the
//   passage, and L is the length of the longer of the two.
// - The quote has at least 20 such characters, without the quotation marks around it.
// - It neither begins nor ends inside a word, as the platform's segmenter sees words.
// - There is only one such place: two passages that reach 90 % and don't overlap make none of them it.
//   Of passages that overlap, the one with the largest share that is the same counts, then the shorter
//   one (so that punctuation the reader didn't write stays out), then the earlier one.
// - Its numbers are the quote's: the same numbers in the same order, a digit of any script being the
//   digit it is. It is asked of the closest passage only, so that no narrower one gets round a number.

import { compared, formOf, peeled, quoteFinder, type Compared, type FoundQuote } from './quote.js';

export interface Passage extends FoundQuote {
  /** What the reader wrote, when the passage isn't word for word what it said; otherwise null. */
  readerQuote: string | null;
}

const MIN_CHARACTERS = 20;
/** A quote is a sentence or a few. Beyond this the search would cost more than it can be worth. */
const MAX_CHARACTERS = 2000;

const words = new Intl.Segmenter(undefined, { granularity: 'word' });
const DIGIT = /\p{Nd}/u;
const NUMBER = /\p{Nd}+/gu;

/** Digits of one script are ten code points in a row from its zero, and scripts can follow each other. */
function digitValue(digit: string): number {
  const point = digit.codePointAt(0)!;
  let zero = point;
  while (DIGIT.test(String.fromCodePoint(zero - 1))) zero--;
  return (point - zero) % 10;
}

const numbersOf = (form: string): string => (form.match(NUMBER) ?? []).map((n) => [...n].map(digitValue).join('')).join(' ');

/** The search for the closest passage of one text. */
function closestFinder(text: string, { form, beginsAt, endsAt }: Compared): (quote: string) => FoundQuote | null {
  const points = [...form];
  // Where each code point begins in `form`, and the other way round.
  const offsets = [0];
  for (const point of points) offsets.push(offsets.at(-1)! + point.length);
  const indexAt = new Int32Array(form.length + 1);
  offsets.forEach((offset, i) => (indexAt[offset] = i));

  const inWord = new Set<number>();
  for (const { segment, index, isWordLike } of words.segment(text)) {
    if (isWordLike) for (let at = index + 1; at < index + segment.length; at++) inWord.add(at);
  }
  /** Where a passage that begins before the code point `i` begins in the original, if it may. */
  const startOf = (i: number) => {
    const at = beginsAt.get(offsets[i]!);
    return at === undefined || inWord.has(at) || points[i] === ' ' ? undefined : at;
  };
  const endOf = (j: number) => {
    const at = endsAt.get(offsets[j]!);
    return at === undefined || inWord.has(at) || points[j - 1] === ' ' ? undefined : at;
  };

  return (quote) => {
    let wanted = formOf(quote);
    // Marks at both ends are the reader's, around the quote. One at one end may be the post's.
    while (/^["'].*["']$/.test(wanted)) wanted = peeled(wanted);
    const pattern = [...wanted];
    const m = pattern.length;
    if (m < MIN_CHARACTERS || m > MAX_CHARACTERS) return null;
    // 10 d <= max(m, n) and n <= m + d, so no passage that counts has more than m / 9 differences.
    const most = Math.floor(m / 9);
    if (points.length < m - most) return null;

    // With at most `most` differences, one of `most + 1` pieces of the quote is in the passage as it
    // is. Only the surroundings of those places are compared.
    const windows: [from: number, to: number][] = [];
    for (let piece = 0; piece <= most; piece++) {
      const from = Math.floor((piece * m) / (most + 1));
      const part = pattern.slice(from, Math.floor(((piece + 1) * m) / (most + 1))).join('');
      for (let at = form.indexOf(part); at >= 0; at = form.indexOf(part, at + 1)) {
        const start = indexAt[at]! - from - most;
        windows.push([Math.max(0, start), Math.min(points.length, start + m + 2 * most)]);
      }
    }
    windows.sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const [from, to] of windows) {
      const last = merged.at(-1);
      if (last && from <= last[1]) last[1] = Math.max(last[1], to);
      else merged.push([from, to]);
    }

    let best: { from: number; to: number; differences: number; length: number; longer: number } | null = null;
    let firstEnd = Infinity;
    let lastStart = -1;
    const column = new Int32Array(m + 1);
    for (const [from, to] of merged) {
      // Where some passage that ends there is close enough, whatever its start. No row below `deepest`
      // can get under `most` in the next column, so none of them is computed.
      for (let i = 0; i <= m; i++) column[i] = i;
      let deepest = Math.min(most, m);
      const ends: number[] = [];
      for (let j = from; j < to; j++) {
        let before = 0;
        const reach = Math.min(deepest + 1, m);
        for (let i = 1; i <= reach; i++) {
          const above = i > deepest ? most + 1 : column[i]!;
          column[i] = Math.min(before + (pattern[i - 1] === points[j] ? 0 : 1), above + 1, column[i - 1]! + 1);
          before = above;
        }
        deepest = reach;
        while (column[deepest]! > most) deepest--;
        if (deepest === m && endOf(j + 1) !== undefined) ends.push(j + 1);
      }
      // From each such end backwards: the distance to every start. Where the lengths differ by more
      // than `most`, the distance does too, so only that band of the table is computed.
      for (const end of ends) {
        for (let i = 0; i <= m; i++) column[i] = i;
        for (let start = end - 1; start >= Math.max(0, end - m - most); start--) {
          const length = end - start;
          const low = Math.max(1, length - most);
          let before = column[low - 1]!;
          column[low - 1] = low === 1 ? length : most + 1;
          for (let i = low; i <= Math.min(m, length + most); i++) {
            const above = column[i]!;
            column[i] = Math.min(before + (pattern[m - i] === points[start] ? 0 : 1), above + 1, column[i - 1]! + 1);
            before = above;
          }
          if (length < m - most) continue;
          const differences = column[m]!;
          const longer = Math.max(m, length);
          if (10 * differences > longer || startOf(start) === undefined) continue;
          firstEnd = Math.min(firstEnd, end);
          lastStart = Math.max(lastStart, start);
          // Two that don't overlap: nobody knows which was meant.
          if (lastStart >= firstEnd) return null;
          const share = best ? differences * best.longer - best.differences * longer : -1;
          if (share < 0 || (share === 0 && (length < best!.length || (length === best!.length && start < best!.from)))) {
            best = { from: start, to: end, differences, length, longer };
          }
        }
      }
    }
    if (!best || numbersOf(points.slice(best.from, best.to).join('')) !== numbersOf(wanted)) return null;
    const start = startOf(best.from)!;
    const end = endOf(best.to)!;
    return { quote: text.slice(start, end), start, end };
  };
}

/**
 * A search for quotes in one text: the quote as it stands there, or else the closest passage, or null.
 * The text is prepared once, and for the closest passage only when a quote isn't found as it is.
 */
export function passageFinder(text: string): (quote: string) => Passage | null {
  const prepared = compared(text);
  const exact = quoteFinder(text, prepared);
  let closest: ((quote: string) => FoundQuote | null) | undefined;
  return (quote) => {
    const found = exact(quote);
    if (found) return { ...found, readerQuote: null };
    closest ??= closestFinder(text, prepared);
    const near = closest(quote);
    return near && { ...near, readerQuote: quote };
  };
}
