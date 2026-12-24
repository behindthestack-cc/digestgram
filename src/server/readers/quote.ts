// The check of a quote: it gets the stored text of a post and what a model says the post says, and
// gives the stored wording with its places, or nothing. This is the post's wording (#104); what
// differs from it in form alone is form.ts's to say.
//
// Both are brought into one form before they are compared. Any run of white space equals one space,
// though a space never equals none. Invisible characters are ignored. All double quotation marks are
// one, and so are all single ones with the apostrophe. Canonically equal Unicode is equal. Nothing
// else is forgiven: letters that look alike, case, digits and vowel marks all differ. This is why it
// doesn't use the normalisation of the search (shared/normalise.ts), which forgives much more.
// And a quote begins and ends at whole words and numbers (words.ts).

import { insideWords } from './words.js';

export interface FoundQuote {
  /** The stored wording: `text.slice(start, end)`. */
  quote: string;
  start: number;
  end: number;
}

/** What nobody sees, apart from the tags that tell one flag of a region from another. */
const INVISIBLE = /(?![\u{E0020}-\u{E007F}])\p{Default_Ignorable_Code_Point}/u;
const WHITE_SPACE = /\p{White_Space}/u;
const SINGLE_MARKS = new Set("'‘’‚‛‹›＇「」﹁﹂｢｣ʼ❛❜");
/** With the apostrophe letter and the ornaments, which Unicode doesn't list as quotation marks. */
const QUOTATION_MARK = /[\p{Quotation_Mark}ʼ❛❜❝❞]/u;
/** A mark is part of the character before it. */
const MARK = /\p{M}/u;
/** Something to say: not only white space, punctuation, loose marks, control characters and the braille blank. */
const SAYS_SOMETHING = /[^\p{White_Space}\p{P}\p{M}\p{Cc}\p{Cf}\u2800]/u;

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** One letter with its marks, or one run of white space, of a text in the form that is compared. */
export interface Piece {
  form: string;
  /** Where it lies in the original: it starts or ends a whole character there, or `null` if it doesn't. */
  from: number | null;
  to: number | null;
}

function comparedForm(point: string): string {
  if (WHITE_SPACE.test(point)) return ' ';
  if (!QUOTATION_MARK.test(point)) return point;
  return SINGLE_MARKS.has(point) ? "'" : '"';
}

/** The text in the form that is compared, piece by piece. */
function piecesOf(text: string): Piece[] {
  // Where the original's characters begin, so that no cut goes through an emoji or a letter with its marks.
  const starts = [...graphemes.segment(text)].map((s) => s.index);
  const begins = new Set(starts);
  const endOfCharacter = (at: number) => {
    let low = 0;
    let high = starts.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (starts[mid]! <= at) low = mid + 1;
      else high = mid;
    }
    return starts[low] ?? text.length;
  };

  const runs: { chars: string; at: number; last: number }[] = [];
  let at = 0;
  for (const point of text) {
    const here = at;
    at += point.length;
    if (INVISIBLE.test(point)) continue;
    const form = comparedForm(point);
    const run = runs.at(-1);
    if (run && MARK.test(point)) {
      run.chars += form;
      run.last = here;
    } else runs.push({ chars: form, at: here, last: here });
  }

  const pieces: (Piece & { until: number })[] = [];
  for (const run of runs) {
    const form = run.chars.normalize('NFD');
    const until = endOfCharacter(run.last);
    const before = pieces.at(-1);
    if (form === ' ' && before?.form === ' ') {
      before.until = until;
      before.to = until;
      continue;
    }
    // The one before ends inside a character that goes on here.
    if (before && run.at < before.until) before.to = null;
    pieces.push({ form, from: begins.has(run.at) ? run.at : null, to: until, until });
  }
  return pieces;
}

/** Whether it is a quotation mark, in the form that is compared. */
export const isMark = (character: string | undefined): boolean => character === '"' || character === "'";

/** A quote in the form that is compared, without white space around it. */
export const formOf = (quote: string): string => piecesOf(quote).map((p) => p.form).join('').trim();

/** The pieces of a quote, which may begin and end anywhere. */
export const quotePieces = (quote: string): Piece[] => piecesOf(quote);

/** A text in the form that is compared, with the places in the original where a passage may begin and end. */
export interface Compared {
  form: string;
  /** By a position in `form`: where the character there begins in the original. */
  beginsAt: Map<number, number>;
  /** By a position in `form`: where the character before it ends in the original. */
  endsAt: Map<number, number>;
}

/** The pieces of a post: none of them begins or ends a passage inside a word or a number. */
export function postPieces(text: string): Piece[] {
  const inside = insideWords(text);
  return piecesOf(text).map(({ form, from, to }) => ({
    form,
    from: from === null || inside.has(from) ? null : from,
    to: to === null || inside.has(to) ? null : to,
  }));
}

export function compared(pieces: Piece[]): Compared {
  const beginsAt = new Map<number, number>();
  const endsAt = new Map<number, number>();
  let form = '';
  for (const piece of pieces) {
    if (piece.from !== null) beginsAt.set(form.length, piece.from);
    form += piece.form;
    if (piece.to !== null) endsAt.set(form.length, piece.to);
  }
  return { form, beginsAt, endsAt };
}

/**
 * A search for quotes in one text: where a quote stands in it, or null. Quotation marks that the
 * model put around the quote are taken off if it isn't found with them. The text is prepared once,
 * because an answer can hold thousands of quotes of one post.
 */
export function quoteFinder(text: string, prepared: Compared = compared(postPieces(text))): (quote: string) => FoundQuote | null {
  const { form, beginsAt, endsAt } = prepared;

  return (quote) => {
    let wanted = formOf(quote);
    if (!SAYS_SOMETHING.test(wanted)) return null;
    for (;;) {
      for (let i = form.indexOf(wanted); i >= 0; i = form.indexOf(wanted, i + 1)) {
        const start = beginsAt.get(i);
        const end = endsAt.get(i + wanted.length);
        if (start !== undefined && end !== undefined) return { quote: text.slice(start, end), start, end };
      }
      const peeled = wanted.slice(isMark(wanted[0]) ? 1 : 0, isMark(wanted.at(-1)) ? -1 : undefined).trim();
      if (peeled === wanted) return null;
      wanted = peeled;
    }
  };
}

export const findQuote = (text: string, quote: string): FoundQuote | null => quoteFinder(text)(quote);
