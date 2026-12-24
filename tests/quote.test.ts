import { describe, expect, it } from 'vitest';
import { findQuote } from '../src/server/readers/quote.js';

/**
 * The check of a quote (#104): it is in the stored text or it isn't, with the agreed normalisation
 * and nothing else, between whole words and numbers (#127). Compared with a second, plain and slow implementation written another way.
 */

const INVISIBLE = ['\u200B', '\u200C', '\u200D', '\u200E', '\u200F', '\u061C', '\u202B', '\u202C', '\u2067', '\u2069', '\u00AD', '\uFEFF', '\uFE0F', '\uFE0E', '\u2060', '\u2063', '\u034F'];
const SPACES = [' ', '  ', '\n', '\r\n', '\t', '\u00A0', '\u2009', '\u3000', ' \n\n ', '\u2028'];
const DOUBLE = ['"', '“', '”', '„', '«', '»', '‟', '＂'];
const SINGLE = ["'", '‘', '’', '‚', '‹', '›', 'ʼ'];

// ------------------------------------------------------------------ the slow one

const strip = (s: string) => [...s].filter((c) => !INVISIBLE.includes(c)).join('');
const canon = (s: string) =>
  strip(s)
    .replace(/[“”„«»‟＂❝❞]/g, '"')
    .replace(/[‘’‚‹›ʼ❛❜]/g, "'")
    .split(/[ \n\r\t\u00A0\u2009\u3000\u2028]+/)
    .join(' ')
    .trim()
    .normalize('NFD');
const hasWords = (s: string) => /[^\p{P}\s]/u.test(s);
const boundaries = (text: string) => [...[...new Intl.Segmenter().segment(text)].map((s) => s.index), text.length];
const startsWithMark = (s: string) => /^\p{M}/u.test(strip(s).replace(/^\s+/, ''));

/** How many characters of the canonical form somebody sees: of two parts together as many as of each. */
const seen = (s: string) => [...canon(s)].filter((c) => c !== ' ').length;

/** A word or a number of these texts goes on over a cut here: letters, digits and marks, or what joins two. */
function cutsWord(text: string, at: number): boolean {
  const before = strip(text.slice(0, at));
  const after = strip(text.slice(at));
  const word = /[\p{L}\p{M}\p{N}_]/u;
  const [l2, l1] = ['', '', ...before].slice(-2) as [string, string];
  const [r1 = '', r2 = ''] = [...after];
  if (word.test(l1) && word.test(r1)) return true;
  const joins = (mark: string, a: string, b: string) =>
    (/['’ʼ-]/.test(mark) && word.test(a) && word.test(b)) || (/[.,:]/.test(mark) && /\p{N}/u.test(a) && /\p{N}/u.test(b));
  return joins(r1, l1, r2) || joins(l1, l2, r1);
}

/**
 * Every stretch of whole characters of the text whose canonical form is the quote's. The form is only
 * made of stretches with as many characters as the quote: making it of all took most of the time.
 */
function slow(text: string, quote: string): boolean {
  let wanted = canon(quote);
  const cuts = boundaries(text);
  const seenBefore = [0];
  cuts.slice(1).forEach((to, i) => seenBefore.push(seenBefore[i]! + seen(text.slice(cuts[i], to))));
  const whole = cuts.map((at) => !cutsWord(text, at));
  for (;;) {
    if (hasWords(wanted)) {
      const length = seen(wanted);
      for (const [i, from] of cuts.entries()) {
        for (const [j, to] of cuts.entries()) {
          if (to <= from || seenBefore[j]! - seenBefore[i]! !== length || !whole[i] || !whole[j]) continue;
          const part = text.slice(from, to);
          // A mark that follows belongs to the last letter, also when something invisible is between.
          if (canon(part) === wanted && !startsWithMark(part) && !startsWithMark(text.slice(to))) return true;
        }
      }
    }
    const peeled = wanted.replace(/^["']/, '').replace(/["']$/, '').trim();
    if (peeled === wanted) return false;
    wanted = peeled;
  }
}

// ------------------------------------------------------------------ generated texts

let seed = 0x104;
const random = () => ((seed = (Math.imul(seed, 48271) >>> 0) % 0x7fffffff) / 0x7fffffff);
const pick = <T>(list: T[]): T => list[Math.floor(random() * list.length)]!;
const int = (n: number) => Math.floor(random() * n);

const WORDS = [
  // Persian, with the invisible joiner and Persian letters; Arabic with vowel marks and Arabic kaf and yeh
  'می\u200Cخواهم', 'آب', 'دریا', 'خرچنگ', 'کتاب\u200Cها', 'گفت', '۱۴۰۳', 'المَدِّ', 'الميناء', 'كتاب', 'يوم', 'قنافذ', '٣٥', 'أعلن',
  // Russian, Ukrainian, English, with ё and accents, composed and decomposed
  'прилив', 'ёж', 'вода', 'сказал', 'молюски', 'café', 'café', 'naïve', 'don’t', 'Tide', 'tide', '2026', 'the', 'rock', 'O', 'А', 'a',
  // emoji, with skin tones, joined and flags
  '🦀', '👨\u200D👩\u200D👧', '👍🏽', '🇮🇷', '❤\uFE0F', '1\uFE0F⃣',
  // punctuation
  '.', ',', '—', '…', '!', ':', '(', ')', '«', '»', '“', '”', '"', "'",
];
const text = () => Array.from({ length: 1 + int(12) }, () => pick(WORDS) + pick([...SPACES, ' ', ' ', ' ', ''])).join('');

/** A change the rules ignore. Never inside a surrogate pair. */
function agreed(quote: string): string {
  const points = [...quote];
  switch (int(5)) {
    case 0:
      points.splice(int(points.length + 1), 0, pick(INVISIBLE));
      return points.join('');
    case 1:
      // JavaScript counts the byte order mark as white space; here it is an invisible character.
      return quote.replace(/[^\S\uFEFF]+/g, () => pick(SPACES));
    case 2:
      return quote.replace(/["“”„«»‟＂]/g, () => pick(DOUBLE)).replace(/['‘’‚‹›ʼ]/g, () => pick(SINGLE));
    case 3:
      return quote.normalize(random() < 0.5 ? 'NFC' : 'NFD');
    default:
      return `${pick(['«', '"', '“', ''])}${quote}${pick(['»', '"', '”', ''])}`;
  }
}

/** A change the rules don't ignore: one character. */
function other(quote: string): string {
  const points = [...quote];
  const at = int(points.length);
  const c = points[at]!;
  const lookalikes: Record<string, string> = { 'ی': 'ي', 'ي': 'ی', 'ک': 'ك', 'ك': 'ک', a: 'а', 'а': 'a', o: 'о', O: '0', '۱': '1', e: 'ё', 'ё': 'е', T: 't', t: 'T', 'م': 'ن', 'е': 'e' };
  const change = int(4);
  if (change === 0 && lookalikes[c]) points[at] = lookalikes[c]!;
  else if (change === 1) points.splice(at, 1);
  else if (change === 2) points.splice(at, 0, pick(['x', 'ا', 'ж', '7', ' ', '…', 'َ']));
  else points[at] = pick(['x', 'ا', 'ж', '7']);
  return points.join('');
}

/** A stretch of whole words or characters of the text: mostly of whole words, now and then cut anywhere. */
function stretch(source: string): string {
  const all = boundaries(source);
  const whole = all.filter((at) => !cutsWord(source, at));
  const cuts = random() < 0.8 && whole.length > 1 ? whole : all;
  const from = int(cuts.length - 1);
  const to = from + 1 + int(cuts.length - 1 - from);
  return source.slice(cuts[from]!, cuts[to]!);
}

/** What a found quote must be: the stored wording, whole characters, that says the same. */
function expectStored(source: string, quote: string, found: NonNullable<ReturnType<typeof findQuote>>): void {
  expect(found.quote).toBe(source.slice(found.start, found.end));
  const cuts = boundaries(source);
  expect(cuts).toContain(found.start);
  expect(cuts).toContain(found.end);
  expect(slow(found.quote, quote), JSON.stringify({ source, quote, found })).toBe(true);
}

describe('the check of quotes', () => {
  it('finds what the slow check finds, and gives the stored wording', { timeout: 60_000 }, () => {
    let yes = 0;
    let no = 0;
    for (let round = 0; round < 4000; round++) {
      const source = text();
      let quote = stretch(source);
      for (let n = int(4); n > 0; n--) quote = agreed(quote);
      const changed = random() < 0.5 && quote.length > 0 ? other(quote) : quote;
      const found = findQuote(source, changed);
      const wanted = slow(source, changed);
      expect(found !== null, JSON.stringify({ source, quote: changed })).toBe(wanted);
      if (found) {
        yes++;
        expectStored(source, changed, found);
      } else no++;
    }
    // Both answers come up often: a check that always says one thing would fail above, this shows the cases do.
    expect(yes).toBeGreaterThan(1000);
    expect(no).toBeGreaterThan(500);
  });

  it('finds every true quote that changed only in the agreed ways', { timeout: 60_000 }, () => {
    for (let round = 0; round < 1500; round++) {
      const source = text();
      const true_ = stretch(source);
      // A stretch of white space, invisible characters or punctuation is no quote.
      if (!hasWords(canon(true_)) || startsWithMark(true_)) continue;
      let quote = true_;
      for (let n = 1 + int(4); n > 0; n--) quote = agreed(quote);
      if (!slow(source, true_)) continue;
      expect(findQuote(source, quote), JSON.stringify({ source, true_, quote })).not.toBeNull();
    }
  });

  it.each([
    ['a space never equals none', 'the rock pool', 'therock pool'],
    ['none never equals a space', 'therock pool', 'the rock'],
    ['case differs', 'The Tide came', 'the Tide'],
    ['Arabic and Persian letters differ', 'كتاب يوم', 'کتاب'],
    ['letters that look alike differ', 'cafe', 'cаfe'],
    ['digits differ', 'on 14 May', 'on ۱۴ May'],
    ['missing vowel marks differ', 'المَدِّ', 'المد'],
    ['a missing accent differs', 'the café door', 'the cafe'],
    ['a missing accent differs when composed apart', 'the café door', 'the cafe'],
    ['a mark after something invisible still belongs', 'cafe\u200B́ door', 'cafe'],
    ['an ellipsis joins no two places', 'the tide came early and stayed', 'the tide … stayed'],
    ['part of a joined emoji', 'a 👨\u200D👩\u200D👧 here', '👨'],
    ['part of a flag', 'a 🇮🇷 here', '🇮'],
    ['the end of a flag', 'a 🇮🇷 here', '🇷 here'],
    ['the end of a joined emoji', 'a 👨\u200D👩\u200D👧 here', '👧 here'],
    ['nothing', 'the rock', ''],
    ['only white space', 'the rock', '  \n '],
    ['only invisible characters', 'the\u200Brock', '\u200B\u200D'],
    ['only characters nobody sees', 'the \u2060 rock \u3164 and \u2800 pool \u0001', '\u2060'],
    ['only a blank that Unicode calls a letter', 'the rock \u3164 pool', '\u3164'],
    ['only a blank that Unicode calls a symbol', 'the rock \u2800 pool', '\u2800'],
    ['only a control character', 'the rock \u0001 pool', '\u0001'],
    ['another flag of the same base', 'from 🏴\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F} here', '🏴\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F} here'],
    ['only punctuation', 'the rock: here — there', '— …'],
    ['only quotation marks', 'say «so» now', '""'],
  ])('%s', (_name, source, quote) => {
    expect(findQuote(source, quote)).toBeNull();
  });

  it.each([
    ['line breaks and no-break spaces', 'the rock\n\npool\u00A0here', 'the rock pool here', 'the rock\n\npool\u00A0here'],
    ['outer white space of the quote', 'the rock pool', '  rock \n', 'rock'],
    ['zero width non-joiner', 'آن را می\u200Cخواهم.', 'میخواهم', 'می\u200Cخواهم'],
    ['the invisible characters Telegram channels hide links in', 'the rock\u2060\u2063 pool', 'the rock pool', 'the rock\u2060\u2063 pool'],
    ['ornamental quotation marks', 'she said ❝the tide❞ twice', 'said "the tide"', 'said ❝the tide❞'],
    ['quotation marks', 'she said «the tide» twice', 'said "the tide"', 'said «the tide»'],
    ['apostrophes', 'we don’t know', "don't", 'don’t'],
    ['composed and decomposed', 'a café there', 'café', 'café'],
    ['marks the model put around it', 'the tide was low', '«the tide was low»', 'the tide was low'],
    ['variation selector', 'we ❤\uFE0F tides', '❤ tides', '❤\uFE0F tides'],
    ['the first of two places', 'tide and tide', 'tide', 'tide'],
  ])('%s', (_name, source, quote, stored) => {
    const found = findQuote(source, quote);
    expect(found?.quote).toBe(stored);
    expect(source.slice(found!.start, found!.end)).toBe(stored);
  });
});
