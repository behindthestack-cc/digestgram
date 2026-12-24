// The one form in which two texts that differ only in form are equal (#127). "Form" is what can't
// carry a meaning:
// - upper and lower case;
// - marks that are optional in writing, such as Arabic vowel marks (see `isForm`); but where both
//   texts have some on the same letter, they have to agree;
// - the few letters written one way or another, listed in `SAME_LETTER`;
// - punctuation, except inside a word, between two numbers and where it says something of its own;
// - an emoji that the quote leaves out. One that it adds, or has in place of another, is a difference;
// - white space: in the Arabic script a space, a joiner and nothing are the same; elsewhere any run of
//   white space is one space, but a space added or left out is a difference ("not able", "notable").
// Digits of any script are the digit they are. Signs and separators of numbers are never form.
//
// Each character of the result still knows where it came from, so that a match gives the post's words,
// and what was left out is kept, so that `agreement` can ask for the marks and the emoji.

import type { Compared, Piece } from './quote.js';

/** By a letter as it may be written: the letter it counts as. Decomposed, after the marks are gone. */
const SAME_LETTER: Record<string, string> = {
  'ي': 'ی', // Arabic yeh on Persian keyboards' ی and the other way round
  'ى': 'ی', // alef maksura, written for either at the end of a word
  'ك': 'ک', // Arabic kaf and Persian keheh are one letter
  'ة': 'ه', // teh marbuta, often typed as heh
  'ς': 'σ', // the Greek sigma at the end of a word
};

const HAMZA = /[ٕٔ]/;

/**
 * Whether a mark on a letter may be left out without changing the word. Not the madda of آ, not the
 * breve of й, and no mark of Latin and Greek letters, which is part of the spelling (German "wurde" and
 * "würde", Spanish "hablo" and "habló"), nor any in scripts whose marks are vowels or tones.
 */
function isForm(base: string, mark: string): boolean {
  if (/\p{Script=Arabic}/u.test(base)) return HAMZA.test(mark) || /[ؐ-ًؚ-ْٖ-ٰٟۖ-ۭ]/.test(mark);
  if (/\p{Script=Hebrew}/u.test(base)) return /[֑-ׇ]/.test(mark); // niqqud and accents
  if (base === 'е' && mark === '̈') return true; // ё
  if (/[аеиоуыэюяіє]/.test(base) && mark === '́') return true; // the stress; on к and г it makes other letters
  return base === 'i' && mark === '̇'; // İ in lower case
}

const DIGIT = /\p{Nd}/u;
const NUMBER = /\p{N}/u;
const WORD = /[\p{L}\p{N}]/u;
const DASH = /[\p{Pd}−]/u;
const ARABIC_LETTER = /(?=\p{L})\p{Script=Arabic}/u;
const NO_SPACE_LETTER = /[\p{Script_Extensions=Han}\p{Script_Extensions=Hiragana}\p{Script_Extensions=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
/** Punctuation that says something of its own about a number or between two words. */
const SAYS = /[%％﹪‰‱٪؉؊&＆﹠′″‴]/u;
const DECIMAL_MARK = /[.,٫．]/u;
const TATWEEL = 'ـ';
const EMOJI = /(?![\p{P}\p{L}🔟➕➖✖➗🟰])[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}]/u;

/** Digits of one script are ten code points in a row from its zero, and scripts can follow each other. */
export function digitValue(digit: string): number {
  const point = digit.codePointAt(0)!;
  let zero = point;
  while (DIGIT.test(String.fromCodePoint(zero - 1))) zero--;
  return (point - zero) % 10;
}

/** The first character of a piece, its letter. */
const baseOf = (piece: Piece | undefined): string => (piece ? String.fromCodePoint(piece.form.codePointAt(0)!) : '');

/** What stands around a mark of punctuation: right beside it, and the next that is neither space, punctuation nor emoji. */
interface Around {
  before: string;
  after: string;
  saidBefore: string;
  saidAfter: string;
}

/** Whether a mark of punctuation belongs to what is written. */
function stays(mark: string, { before, after, saidBefore, saidAfter }: Around): boolean {
  if (SAYS.test(mark)) return true;
  // "3 / 5" isn't "3 - 5", nor "1, 250" the number "1 250".
  if (NUMBER.test(saidBefore) && NUMBER.test(saidAfter)) return true;
  // Letters of these scripts can stand right before the sign of a number: "气温-5度".
  const joinsLoosely = (c: string) => ARABIC_LETTER.test(c) || NO_SPACE_LETTER.test(c);
  if (!WORD.test(before) || joinsLoosely(before)) {
    if (DASH.test(mark) && /[\p{N}\p{Sc}]/u.test(saidAfter)) return true;
    return DECIMAL_MARK.test(mark) && DIGIT.test(after) && !WORD.test(before);
  }
  // Between two letters ("don't", "re-sign", "now,here"), where a space would not be the same.
  return WORD.test(after) && !joinsLoosely(after);
}

/** A piece as it is compared, and the marks that were left out of it. */
function writtenAs(piece: Piece): { written: string; optional: string } {
  const [letter, ...marks] = [...piece.form.toLowerCase()];
  const base = letter!;
  if (DIGIT.test(base)) return { written: digitValue(base) + marks.join(''), optional: '' };
  if (DASH.test(base)) return { written: '-', optional: '' };
  if (/\p{P}/u.test(base)) return { written: piece.form.normalize('NFKC'), optional: '' }; // "％" is "%"
  return {
    written: (SAME_LETTER[base] ?? base) + marks.filter((m) => !isForm(base, m)).join(''),
    optional: marks.filter((m) => isForm(base, m) && !HAMZA.test(m)).join(''),
  };
}

interface Emoji {
  form: string;
  from: number | null;
  to: number | null;
}

/** A text in the form in which only meaning is left, and what was left out of it. */
export interface Meaning extends Compared {
  /** By the position of a letter in `form`: its optional marks. */
  marks: Map<number, string>;
  /** By the position in `form` after the last character before them: the emoji that stand there. */
  emoji: Map<number, Emoji[]>;
}

/** By a place in the pieces: the next character from there on that is neither space, punctuation nor emoji. */
function saidFrom(pieces: Piece[]): string[] {
  const said = Array<string>(pieces.length + 1).fill('');
  for (let i = pieces.length - 1; i >= 0; i--) {
    const base = baseOf(pieces[i]);
    said[i] = /[ \p{P}]/u.test(base) || EMOJI.test(base) ? said[i + 1]! : base;
  }
  return said;
}

export function meaningOf(pieces: Piece[]): Meaning {
  const beginsAt = new Map<number, number>();
  const endsAt = new Map<number, number>();
  const marks = new Map<number, string>();
  const emoji = new Map<number, Emoji[]>();
  const said = saidFrom(pieces);
  let form = '';
  /** What was left out since the last character: white space, or what parts two words as a space does. */
  let space = false;
  let gap = false;
  let last = '';
  let saidBefore = '';

  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i]!;
    const base = baseOf(piece);
    if (base === ' ') {
      space = true;
      continue;
    }
    if (base === TATWEEL) continue;
    if (EMOJI.test(base) && !(NUMBER.test(saidBefore) && NUMBER.test(said[i]!))) {
      // One emoji can be several pieces: a flag, a skin tone, a family.
      const whole: Emoji = { ...piece };
      while (pieces[i]!.to === null && i + 1 < pieces.length) whole.form += pieces[++i]!.form;
      whole.to = pieces[i]!.to;
      emoji.set(form.length, [...(emoji.get(form.length) ?? []), whole]);
      gap = true;
      continue;
    }
    // Quotation marks came as " and ', which are punctuation too.
    const around = { before: baseOf(pieces[i - 1]), after: baseOf(pieces[i + 1]), saidBefore, saidAfter: said[i]! };
    if (/\p{P}/u.test(base) && !stays(base, around)) {
      // Without spaces, a comma is all that parts "不，可以" (no, you may) from "不可以" (you may not).
      if (/[\p{Po}\p{Pd}]/u.test(base) && [around.before, around.after].some((c) => NO_SPACE_LETTER.test(c))) space = true;
      continue;
    }
    const parted = space || (gap && !NO_SPACE_LETTER.test(last) && !NO_SPACE_LETTER.test(base));
    if (parted && form !== '' && !ARABIC_LETTER.test(last) && !ARABIC_LETTER.test(base)) form += ' ';
    space = false;
    gap = false;
    last = base;
    if (said[i] === base) saidBefore = base;
    const { written, optional } = writtenAs(piece);
    if (optional) marks.set(form.length, optional);
    if (piece.from !== null) beginsAt.set(form.length, piece.from);
    form += written;
    if (piece.to !== null) endsAt.set(form.length, piece.to);
  }
  return { form, beginsAt, endsAt, marks, emoji };
}

/** The same emoji, or the post's one without its skin tone. */
const isEmojiOf = (wrote: Emoji, post: Emoji): boolean => wrote.form === post.form || wrote.form === post.form.replace(/\p{Emoji_Modifier}/gu, '');

/** The post's emoji that the quote's are, in their order, or null if the quote has one that isn't there. */
function sameEmoji(wrote: Emoji[], post: Emoji[]): Emoji[] | null {
  const same: Emoji[] = [];
  for (const one of post) if (same.length < wrote.length && isEmojiOf(wrote[same.length]!, one)) same.push(one);
  return same.length === wrote.length ? same : null;
}

/**
 * Whether what was left out of the quote agrees with the post, where the quote's form stands at `at` in
 * the post's: null if not, otherwise where the emoji around the quote begin and end in the post, if it has any.
 */
export function agreement(quote: Meaning, post: Meaning, at: number): { start?: number; end?: number } | null {
  for (const [i, wrote] of quote.marks) {
    const there = post.marks.get(at + i) ?? '';
    const holds = (all: string, some: string) => [...some].every((m) => all.includes(m));
    if (!holds(there, wrote) && !holds(wrote, there)) return null;
  }
  const around: { start?: number; end?: number } = {};
  for (const [i, wrote] of quote.emoji) {
    if (i === 0) {
      // The nearest ones before the first letter, so they are looked for backwards.
      const there = post.emoji.get(post.form[at - 1] === ' ' ? at - 1 : at) ?? [];
      const same = sameEmoji(wrote.toReversed(), there.toReversed());
      if (!same) return null;
      around.start = same.at(-1)!.from ?? undefined;
      continue;
    }
    const same = sameEmoji(wrote, post.emoji.get(at + i) ?? []);
    if (!same) return null;
    if (i === quote.form.length) around.end = same.at(-1)!.to ?? undefined;
  }
  return around;
}
