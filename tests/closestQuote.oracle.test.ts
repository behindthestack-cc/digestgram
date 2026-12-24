import { describe, expect, it } from 'vitest';
import { findPassage } from './helpers/findPassage.js';

/**
 * The nearly right quotes (#117) against a plain, slow search written another way: every stretch of the
 * post that begins and ends between words is compared with the whole edit distance table. And
 * whatever the reader wrote, a quote that is shown is a passage of the stored post.
 */

const INVISIBLE = ['​', '‌', '‍', '⁠', '­', '‏'];
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

const canon = (s: string) =>
  [...s]
    .filter((c) => !INVISIBLE.includes(c))
    .join('')
    .replace(/[“”„«»]/g, '"')
    .replace(/[‘’ʼ]/g, "'")
    .split(/\s+/)
    .join(' ')
    .trim()
    .normalize('NFD');

function distance(a: string[], b: string[]): number {
  const table = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      table[i]![j] = Math.min(table[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1), table[i - 1]![j]! + 1, table[i]![j - 1]! + 1);
    }
  }
  return table[a.length]![b.length]!;
}

/** The value of the digits these texts are made of. */
const DIGITS = ['0123456789', '۰۱۲۳۴۵۶۷۸۹', '٠١٢٣٤٥٦٧٨٩'];
const numbers = (s: string) =>
  (s.match(/\p{Nd}+/gu) ?? []).map((n) => [...n].map((d) => Math.max(...DIGITS.map((set) => set.indexOf(d)))).join('')).join(' ');

/** Whether the text can't be cut at `at`: inside a word or a number of these alphabets. */
function insideWord(text: string, at: number): boolean {
  const visible = (s: string) => [...s].filter((c) => !INVISIBLE.includes(c)).join('');
  const before = visible(text.slice(0, at));
  const after = visible(text.slice(at));
  const word = /[\p{L}\p{M}\p{N}]/u;
  const left = before.slice(-1);
  const right = after.slice(0, 1);
  if (word.test(left) && word.test(right)) return true;
  // An apostrophe between two letters, a point between two digits.
  if (right === '’') return word.test(left) && word.test(after.slice(1, 2));
  if (left === '’') return word.test(before.slice(-2, -1)) && word.test(right);
  if (right === '.') return /\p{N}/u.test(left) && /\p{N}/u.test(after.slice(1, 2));
  if (left === '.') return /\p{N}/u.test(before.slice(-2, -1)) && /\p{N}/u.test(right);
  return false;
}

type Expected = { start: number; end: number } | null;

function slow(text: string, quote: string): Expected {
  let wanted = canon(quote);
  while (wanted.length > 1 && `"'`.includes(wanted[0]!) && `"'`.includes(wanted.at(-1)!)) wanted = wanted.slice(1, -1).trim();
  const pattern = [...wanted];
  const m = pattern.length;
  if (m < 20) return null;
  // Only between whole characters that somebody sees, and not inside a word.
  const characters = [...graphemes.segment(text)].filter((g) => canon(g.segment) !== '');
  const starts = characters.map((g) => g.index).filter((i) => !insideWord(text, i));
  const ends = characters.map((g) => g.index + g.segment.length).filter((i) => !insideWord(text, i));

  const near: { start: number; end: number; d: number; longer: number; length: number; form: string }[] = [];
  for (const start of starts) {
    for (const end of ends) {
      if (end <= start) continue;
      const form = canon(text.slice(start, end));
      const length = [...form].length;
      // Further apart in length than a tenth can't be 90 % the same.
      if (length * 10 > m * 12 || length * 10 < m * 8) continue;
      const d = distance(pattern, [...form]);
      const longer = Math.max(m, length);
      if (10 * d <= longer) near.push({ start, end, d, longer, length, form });
    }
  }
  if (near.some((a) => near.some((b) => a.end <= b.start))) return null;
  near.sort((a, b) => a.d * b.longer - b.d * a.longer || a.length - b.length || a.start - b.start);
  const best = near[0];
  return best && numbers(best.form) === numbers(wanted) ? { start: best.start, end: best.end } : null;
}

// ------------------------------------------------------------------ generated cases

let seed = 0x117;
const random = () => ((seed = (Math.imul(seed, 48271) >>> 0) % 0x7fffffff) / 0x7fffffff);
const int = (n: number) => Math.floor(random() * n);
const pick = <T>(list: T[]): T => list[int(list.length)]!;

const SCRIPTS = {
  Persian: ['می‌خواهم', 'دریا', 'کتاب‌ها', 'گفت', 'شورای', 'شهر', 'بندرگاه', '۱۴۰۳', '۲۵', 'امروز', 'ماهیگیران', 'را'],
  Arabic: ['المَدِّ', 'الميناء', 'كتاب', 'يوم', 'أعلن', 'المجلس', 'الصيادون', '٣٥', '١٢', 'إلى', 'مدينة'],
  Cyrillic: ['прилив', 'ёж', 'вода', 'сказал', 'рыбаки', 'гавань', 'сегодня', 'совет', '2026', '40', 'не', 'в'],
  Latin: ['harbour', 'café', 'fishermen', 'council', 'blocked', 'the', 'road', 'not', 'don’t', '250', '1.5', 'a'],
};
const GAPS = [' ', ' ', ' ', ' ', '  ', '\n', ', ', '. ', ' — ', ' «', '» ', '! '];

const post = (words: string[]) => Array.from({ length: 6 + int(14) }, () => pick(words) + pick(GAPS)).join('') + (random() < 0.2 ? '🦀' : '');

/** A stretch of the post from one gap to another, with the reader's slips. */
function quoted(source: string, words: string[]): string {
  const tokens = source.split(/(\s+)/);
  const from = int(Math.max(1, tokens.length - 6));
  let quote = tokens.slice(from, from + 3 + int(14)).join('').trim();
  for (let n = int(4); n > 0; n--) {
    const points = [...quote];
    const at = int(points.length);
    const letter = pick([...pick(words)]);
    const parts = quote.split(' ');
    const word = int(parts.length);
    switch (int(8)) {
      case 0:
        points.splice(at, 1);
        break;
      case 1:
        points.splice(at, 0, letter);
        break;
      case 2:
        points[at] = letter;
        break;
      case 3:
        parts.splice(word, 1);
        break;
      case 4:
        parts.splice(word, 0, pick(words));
        break;
      case 5:
        parts[word] = pick(words);
        break;
      case 6:
        points.splice(at, 0, pick(INVISIBLE));
        break;
      default:
        quote = `«${quote}»`;
        continue;
    }
    quote = (n % 2 && parts.join(' ') !== quote ? parts.join(' ') : points.join('')).trim();
  }
  return quote;
}

describe('nearly right quotes', () => {
  it.each(Object.entries(SCRIPTS))('are what a slow search finds, and passages of the post: %s', { timeout: 120_000 }, (_script, words) => {
    let nearly = 0;
    let refused = 0;
    for (let round = 0; round < 150; round++) {
      // Every third post has its beginning twice, so that two places are close.
      let source = post(words);
      if (round % 3 === 0) source += ` ${source.slice(0, int(source.length))}`;
      const quote = quoted(source, words);
      const found = findPassage(source, quote);
      const why = JSON.stringify({ source, quote, found });
      if (found) expect(found.quote, why).toBe(source.slice(found.start, found.end));
      // The exact check has its own oracle, and what differs in form alone has its cases in sameWords.test.ts.
      if (found?.verified) continue;
      const expected = slow(source, quote);
      expect(found && { start: found.start, end: found.end }, why).toEqual(expected);
      if (found) {
        expect(found.readerQuote).toBe(quote);
        nearly++;
      } else refused++;
    }
    expect(nearly).toBeGreaterThan(10);
    expect(refused).toBeGreaterThan(10);
  });

  it('are never verified for a quote that was made up', () => {
    const words = [...SCRIPTS.Latin, ...SCRIPTS.Cyrillic];
    for (let round = 0; round < 200; round++) {
      const source = post(SCRIPTS.Latin);
      const madeUp = Array.from({ length: 6 }, () => pick(words)).join(' ');
      const found = findPassage(source, madeUp);
      if (found) expect(found.quote).toBe(source.slice(found.start, found.end));
      // Made up of other words than the post's, so at most nearly right.
      if (found && !found.verified) expect(slow(source, madeUp)).not.toBeNull();
    }
  });
});
