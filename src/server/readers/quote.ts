// The check of a quote: it gets the stored text of a post and what a model says the post says, and
// gives the stored wording with its places, or nothing. "Verified" means exactly this (#104).
//
// Both are brought into one form before they are compared. Any run of white space equals one space,
// though a space never equals none. Invisible characters are ignored. All double quotation marks are
// one, and so are all single ones with the apostrophe. Canonically equal Unicode is equal. Nothing
// else is forgiven: letters that look alike, case, digits and vowel marks all differ. This is why it
// doesn't use the normalisation of the search (shared/normalise.ts), which forgives much more.

export interface FoundQuote {
  /** The stored wording: `text.slice(start, end)`. */
  quote: string;
  start: number;
  end: number;
}

const INVISIBLE = /[\u00AD\u061C\u180B-\u180D\u180F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFE00-\uFE0F\uFEFF\u{E0100}-\u{E01EF}]/u;
const WHITE_SPACE = /\p{White_Space}/u;
const SINGLE_MARKS = new Set("'‘’‚‛‹›＇「」﹁﹂｢｣ʼ");
const QUOTATION_MARK = /\p{Quotation_Mark}/u;
/** A mark is part of the character before it. */
const MARK = /\p{M}/u;
/** Something to say: not only white space and punctuation. */
const SAYS_SOMETHING = /[^\p{White_Space}\p{P}]/u;

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** One letter with its marks, or one run of white space, of a text in the form that is compared. */
interface Piece {
  form: string;
  /** Where it lies in the original: it starts or ends a whole character there, or `null` if it doesn't. */
  from: number | null;
  to: number | null;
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
    const form = WHITE_SPACE.test(point) ? ' ' : QUOTATION_MARK.test(point) || point === 'ʼ' ? (SINGLE_MARKS.has(point) ? "'" : '"') : point;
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

/** A quote in the form that is compared, without white space around it. */
const formOf = (quote: string): string => piecesOf(quote).map((p) => p.form).join('').trim();

/**
 * Where the quote stands in the text, or null. Quotation marks that the model put around the quote
 * are taken off if it isn't found with them.
 */
export function findQuote(text: string, quote: string): FoundQuote | null {
  const pieces = piecesOf(text);
  const form = pieces.map((p) => p.form).join('');
  // Where each piece begins and ends in `form`.
  const beginsAt = new Map<number, number>();
  const endsAt = new Map<number, number>();
  let offset = 0;
  for (const piece of pieces) {
    if (piece.from !== null) beginsAt.set(offset, piece.from);
    offset += piece.form.length;
    if (piece.to !== null) endsAt.set(offset, piece.to);
  }

  let wanted = formOf(quote);
  while (SAYS_SOMETHING.test(wanted)) {
    for (let i = form.indexOf(wanted); i >= 0; i = form.indexOf(wanted, i + 1)) {
      const start = beginsAt.get(i);
      const end = endsAt.get(i + wanted.length);
      if (start !== undefined && end !== undefined) return { quote: text.slice(start, end), start, end };
    }
    const peeled = wanted.replace(/^["']/, '').replace(/["']$/, '').trim();
    if (peeled === wanted) break;
    wanted = peeled;
  }
  return null;
}
