import { describe, expect, it } from 'vitest';
import { findPassage } from './helpers/findPassage.js';

/**
 * The outcome of a quote (#127) for generated posts, known from how the quote was made and not from
 * the code: a stretch of whole words is the post's wording; changed in form alone it is verified with
 * the mark, at the same place; with one change of meaning on top it is never verified.
 */

let seed = 127;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const int = (n: number) => Math.floor(random() * n);
const pick = <T>(from: readonly T[]): T => from[int(from.length)]!;

// No word is the beginning or the end of another, or another with a letter more.
const WORDS: Record<string, string[]> = {
  English: ['harbour', 'council', 'boats', 'closed', 'winter', 'fishermen', 'order', 'signed', 'road', 'people', 'later', 'money'],
  German: ['Hafen', 'Fischer', 'geschlossen', 'Straße', 'können', 'Boote', 'heute', 'Größe', 'Winter', 'später', 'Geld', 'müde'],
  Spanish: ['puerto', 'cerró', 'pescadores', 'mañana', 'barcos', 'dinero', 'calle', 'también', 'invierno', 'orden', 'gente', 'luz'],
  Russian: ['гавань', 'рыбаки', 'ещё', 'закрыли', 'зимой', 'лодки', 'дорога', 'деньги', 'приказ', 'посёлок', 'люди', 'вчера'],
  Persian: ['بندرگاه', 'ماهیگیران', 'قایق', 'زمستان', 'شورای', 'کشتی', 'دیروز', 'مردم', 'خیابان', 'پول', 'گفتند', 'بستند'],
  Arabic: ['الميناء', 'الصيادون', 'مدينة', 'أمس', 'مُغلَق', 'قارب', 'الشتاء', 'طريق', 'مؤتمر', 'نقود', 'ساحل', 'كبير'],
  Chinese: ['港口', '渔民', '关闭', '冬天', '道路', '船只', '城市', '昨天', '命令', '金钱', '海岸', '人们'],
};
const EMOJI = ['🦀', '👍🏽', '🇳🇴', '👩‍👩‍👧', '❤️'];
const isArabic = (script: string) => script === 'Persian' || script === 'Arabic';

interface Token {
  word: string;
  /** What stands between it and the next: white space, with a comma or an emoji. */
  after: string;
}

function postOf(script: string): Token[] {
  const words = [...WORDS[script]!].sort(() => random() - 0.5).slice(0, 8);
  const space = script === 'Chinese' ? '' : ' ';
  return words.map((word, i) => {
    const number = random() < 0.2 ? `${space}${pick(['-3', '2.5', '1,250', '12:30', '7'])}${space || '艘'}` : '';
    const after = number || pick([space, space, space, script === 'Chinese' ? '，' : isArabic(script) ? '، ' : ', ', `${space}${pick(EMOJI)}${space}`]);
    return { word, after: i === words.length - 1 ? '.' : after };
  });
}

/** Another way to write the same, by hand for each script; the same text where there is none. */
function inOtherForm({ word, after }: Token, script: string): Token {
  const forms: ((w: string) => string)[] = [(w) => (w.includes('ß') ? w : w.toUpperCase()), (w) => w];
  if (script === 'Russian') forms.push((w) => w.replaceAll('ё', 'е'));
  if (isArabic(script)) forms.push((w) => w.replace('ی', 'ي'), (w) => w.replace('ک', 'ك'), (w) => w.replace('ة', 'ه'), (w) => w.replace('أ', 'ا'), (w) => w.replace(/[ً-ْ]/g, ''));
  const form = pick(forms);
  const isPlain = !/[\p{Nd}]/u.test(after);
  const gap = script === 'Chinese' ? '' : ' ';
  // An emoji may go; a comma may go too where a space stays, and is another mark in Chinese.
  if (isPlain && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(after) && random() < 0.6) return { word: form(word), after: gap };
  if (isPlain && /[,،，]/.test(after) && random() < 0.6) return { word: form(word), after: script === 'Chinese' ? '、' : pick([' ', '; ', ' - ']) };
  return { word: form(word), after };
}

/** One change that can carry a meaning. */
const CHANGES: ((tokens: Token[]) => void)[] = [
  (t) => void t.splice(int(t.length), 1), // a word lost
  (t) => void t.splice(int(t.length), 0, { word: pick(['not', 'не', 'nicht', 'لا', '不']), after: ' ' }), // a negation added
  (t) => {
    const one = pick(t.slice(1)); // the first letter lost; at the beginning, Chinese has no whole word to ask for
    one.word = one.word.slice(1);
  },
  (t) => {
    const one = pick(t);
    one.word += 'x';
  },
  (t) => {
    const [a, b] = [t[0]!, t[1]!];
    [a.word, b.word] = [b.word, a.word];
  },
  (t) => void (pick(t).word += ' 🐟'), // an emoji added
  (t) => void (t[0]!.after = ` 9${t[0]!.after}`), // a number added
];

const textOf = (tokens: Token[]) => tokens.map((t) => t.word + t.after).join('');
/** A quote ends with its last word. */
const quoteOf = (tokens: Token[]) => textOf(tokens.slice(0, -1)) + tokens.at(-1)!.word;

describe('the outcome of a generated quote', () => {
  it.each(Object.keys(WORDS))('is what its making says: %s', (script) => {
    const seen = { exact: 0, form: 0, changed: 0 };
    for (let round = 0; round < 200; round++) {
      const tokens = postOf(script);
      const post = textOf(tokens);
      const from = int(4);
      const part = tokens.slice(from, from + 3 + int(tokens.length - from - 3));
      const start = textOf(tokens.slice(0, from)).length;
      const own = quoteOf(part);

      expect(findPassage(post, own), post).toEqual({ quote: own, start, end: start + own.length, readerQuote: null, verified: true });
      seen.exact++;

      const formed = part.map((t) => inOtherForm(t, script));
      const quote = quoteOf(formed);
      const same = findPassage(post, quote);
      expect(same, JSON.stringify({ post, quote })).toMatchObject({ quote: own, start, verified: true });
      if (same!.readerQuote !== null) seen.form++;

      const other = formed.map((t) => ({ ...t }));
      pick(CHANGES)(other);
      const wrong = quoteOf(other);
      // A stretch of the post is one, also when a word at its end was dropped.
      const isStill = [part.slice(1), part.slice(0, -1)].some((p) => other.length === p.length && p.every((t, i) => t.word === part[part.indexOf(t)]!.word && other[i]!.word === formed[part.indexOf(t)]!.word));
      if (isStill) continue;
      const found = findPassage(post, wrong);
      expect(found?.verified ?? false, JSON.stringify({ post, wrong, found })).toBe(false);
      if (found) expect(found.quote).toBe(post.slice(found.start, found.end));
      seen.changed++;
    }
    expect(Math.min(seen.changed, script === 'Chinese' ? 100 : seen.form), JSON.stringify(seen)).toBeGreaterThan(30);
  });
});
