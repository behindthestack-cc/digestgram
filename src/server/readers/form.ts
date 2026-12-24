// The one form in which two texts that differ only in form are equal (#127). "Form" is what can't
// carry a meaning:
// - upper and lower case;
// - vowel marks and diacritics that are optional in writing (see `isForm`);
// - the few letters written one way or another, listed in `SAME_LETTER`;
// - punctuation, except where it stands inside a word or a number;
// - white space: in the Arabic script a space, a joiner and nothing are the same; elsewhere any run of
//   white space is one space, but a space added or left out is a difference ("not able", "notable").
// Digits of any script are the digit they are. Signs and separators of numbers are never form.
//
// Each character of the result still knows where it came from, so that a match gives the post's words.

import type { Compared, Piece } from './quote.js';

/** By a letter as it may be written: the letter it counts as. Decomposed, after the marks are gone. */
const SAME_LETTER: Record<string, string> = {
  'ي': 'ی', // Arabic yeh on Persian keyboards' ی and the other way round
  'ى': 'ی', // alef maksura, written for either at the end of a word
  'ك': 'ک', // Arabic kaf and Persian keheh are one letter
  'ة': 'ه', // teh marbuta, often typed as heh
  'ς': 'σ', // the Greek sigma at the end of a word
};

/**
 * Whether a mark on a letter may be left out without changing the word. Not the madda of آ, not the
 * breve of й, and nothing in scripts whose marks are vowels or tones that words differ by.
 */
function isForm(base: string, mark: string): boolean {
  if (/\p{Script=Arabic}/u.test(base)) return /[ؐ-ًؚ-ْٔ-ٰٟۖ-ۭ]/.test(mark); // harakat, and the hamza of أ إ ؤ ئ
  if (/\p{Script=Hebrew}/u.test(base)) return /[֑-ׇ]/.test(mark); // niqqud and accents
  if (/\p{Script=Cyrillic}/u.test(base)) return /[̀́]/.test(mark) || (base === 'е' && mark === '̈'); // stress, and ё
  return /\p{Script=Latin}|\p{Script=Greek}/u.test(base) && /[̀-ͯ]/.test(mark);
}

const DIGIT = /\p{Nd}/u;
const WORD = /[\p{L}\p{N}]/u;
const ARABIC_LETTER = /(?=\p{L})\p{Script=Arabic}/u;
const NO_SPACE_LETTER = /[\p{Script_Extensions=Han}\p{Script_Extensions=Hiragana}\p{Script_Extensions=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
/** Punctuation that says something of its own about a number or between two words. */
const SAYS = /[%‰‱٪؉؊&]/u;
const BEFORE_A_NUMBER = /[-‐‑‒–−.,٫]/u;
const TATWEEL = 'ـ';

/** Digits of one script are ten code points in a row from its zero, and scripts can follow each other. */
export function digitValue(digit: string): number {
  const point = digit.codePointAt(0)!;
  let zero = point;
  while (DIGIT.test(String.fromCodePoint(zero - 1))) zero--;
  return (point - zero) % 10;
}

/** The first character of a piece, its letter. */
const baseOf = (piece: Piece | undefined): string => (piece ? String.fromCodePoint(piece.form.codePointAt(0)!) : '');

/** Whether a mark of punctuation belongs to what is written, given what stands right beside it. */
function staysBetween(mark: string, before: string, after: string): boolean {
  if (SAYS.test(mark)) return true;
  if (DIGIT.test(after) && BEFORE_A_NUMBER.test(mark) && !WORD.test(before)) return true;
  if (!WORD.test(before) || !WORD.test(after)) return false;
  if (DIGIT.test(before) && DIGIT.test(after)) return true;
  // Between two letters ("don't", "re-sign", "now,here"), where a space would not be the same.
  return ![before, after].some((c) => ARABIC_LETTER.test(c) || NO_SPACE_LETTER.test(c));
}

function writtenAs(piece: Piece): string {
  const [letter, ...marks] = [...piece.form.toLowerCase()];
  const base = letter!;
  if (DIGIT.test(base)) return digitValue(base) + marks.join('');
  if (base === '−') return '-';
  return (SAME_LETTER[base] ?? base) + marks.filter((m) => !isForm(base, m)).join('');
}

/** The pieces of a text in the form in which only meaning is left. */
export function meaningOf(pieces: Piece[]): Compared {
  const beginsAt = new Map<number, number>();
  const endsAt = new Map<number, number>();
  let form = '';
  let space = false;
  let last = '';
  pieces.forEach((piece, i) => {
    const base = baseOf(piece);
    if (base === ' ') {
      space = true;
      return;
    }
    if (base === TATWEEL) return;
    // Quotation marks came as " and ', which are punctuation too.
    if (/\p{P}/u.test(base) && !staysBetween(base, baseOf(pieces[i - 1]), baseOf(pieces[i + 1]))) return;
    if (space && form !== '' && !ARABIC_LETTER.test(last) && !ARABIC_LETTER.test(base)) form += ' ';
    space = false;
    last = base;
    if (piece.from !== null) beginsAt.set(form.length, piece.from);
    form += writtenAs(piece);
    if (piece.to !== null) endsAt.set(form.length, piece.to);
  });
  return { form, beginsAt, endsAt };
}
