// Text as a search reads it: two spellings that a reader takes for the same word normalise to the
// same string. Case, accents, the Arabic and Persian forms of a letter, vowel signs, invisible
// characters and the kind of white space don't count. Emoji stay, and й, ї and ґ are letters.
//
// A post is mostly characters that stay as they are, so the text is scanned by code unit, the others
// are looked up, and what stays is copied in one piece. This is what keeps thousands of posts fast.

/** Characters that normalise to themselves. Every other one is looked up; the space is treated apart. */
const PLAIN = new RegExp(
  '^[!-@\\[-_a-~«»' +
    'а-яєіїґ' + // Cyrillic
    '\\u060C\\u061B\\u061F\\u0621\\u0627-\\u063A\\u0641\\u0642\\u0644-\\u0648\\u067E\\u0686\\u0698\\u06A9\\u06AF\\u06CC]$', // Arabic
  'u',
);

const MARK = /^\p{M}/u;
const INVISIBLE = /\p{Default_Ignorable_Code_Point}/u;
/** The scripts whose combining signs are accents or vowel signs a search does without. */
const SIGNS_DONT_COUNT = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Hebrew}]/u;
/** A sign with nothing to stand on. */
const LOOSE_SIGN = /[̀-֑ͯ-ׇؐ-ًؚ-ٰٟۖ-ۭ࣓-ࣿ]/;
const APOSTROPHE = /^[`´ʹʻʼ‘’′＇]/u;
const EMOJI_BEFORE_JOINER = /^[\p{Extended_Pictographic}\p{Emoji_Modifier}]/u;
const EMOJI_AFTER_JOINER = /^\p{Extended_Pictographic}/u;
const JOINER = '\u200D';

/** `before` is what stands before the joiner in the normalised text. */
function joinsEmoji(before: string, original: string, at: number): boolean {
  return (
    EMOJI_BEFORE_JOINER.test(Array.from(before).pop() ?? '') && EMOJI_AFTER_JOINER.test(original.slice(at + 1, at + 3))
  );
}

/** One form for the letters that count as the same. */
const LETTERS: Record<string, string> = {
  ı: 'i',
  ς: 'σ',
  ß: 'ss', // its capitals are SS
  'ي': 'ی', // Arabic yeh, as the Persian one
  'ى': 'ی', // alef maksura
  'ك': 'ک', // Arabic kaf, as the Persian one
  'ڪ': 'ک',
  'ٱ': 'ا', // alef wasla
  'ھ': 'ه', // the forms of heh
  'ہ': 'ه',
  'ە': 'ه',
  'ـ': '', // the stretching sign
};

function letter(c: string): string {
  const known = LETTERS[c];
  if (known !== undefined) return known;
  const code = c.charCodeAt(0);
  // Arabic-Indic and Persian digits.
  if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
  if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0);
  if (APOSTROPHE.test(c)) return "'";
  return /\s/.test(c) ? ' ' : c;
}

/** Subdivision flags are spelled with these invisible characters, so they count. */
const isTag = (c: string) => {
  const code = c.codePointAt(0)!;
  return code >= 0xe0020 && code <= 0xe007f;
};

function normaliseCluster(cluster: string): string {
  if (APOSTROPHE.test(cluster)) return "'" + normaliseCluster(cluster.slice(1));
  let parts = cluster.normalize('NFKD').toLowerCase();
  // A vowel sign shown on its own decomposes to a space and the sign.
  if (parts.length > 1 && parts[0] === ' ' && /^[\p{M}ـ]/u.test(parts.slice(1))) parts = parts.slice(1);
  let out = '';
  let base = '';
  for (const c of parts) {
    if (INVISIBLE.test(c)) {
      if (isTag(c)) out += c;
    } else if (MARK.test(c)) {
      const counts = base
        ? !SIGNS_DONT_COUNT.test(base) ||
          (c === '̆' && /\p{Script=Cyrillic}/u.test(base)) || // й
          (c === '̈' && base === 'і') // ї
        : !LOOSE_SIGN.test(c);
      if (counts) out += c;
    } else {
      base = letter(c);
      out += base;
    }
  }
  return out.normalize('NFC');
}

const known = new Map<string, string>();

function lookUp(cluster: string): string {
  let result = known.get(cluster);
  if (result === undefined) {
    result = normaliseCluster(cluster);
    if (known.size >= 20_000) known.clear();
    known.set(cluster, result);
  }
  return result;
}

/** What a UTF-16 code unit is, found out when it is first met. */
const enum Kind {
  unmet,
  plain,
  other,
  mark,
  /** Half of a character beyond the first 65,536. */
  half,
}
const kinds = new Uint8Array(0x10000);
/** For an `other` character on its own, what it normalises to. */
const single: string[] = [];

function kindOf(code: number): Kind {
  let kind = kinds[code] as Kind;
  if (kind === Kind.unmet) {
    const c = String.fromCharCode(code);
    kind = code >= 0xd800 && code <= 0xdfff ? Kind.half : MARK.test(c) ? Kind.mark : PLAIN.test(c) ? Kind.plain : Kind.other;
    if (kind === Kind.other) single[code] = normaliseCluster(c);
    kinds[code] = kind;
  }
  return kind;
}

const markAt = (text: string, at: number): boolean => {
  if (at >= text.length) return false;
  const kind = kindOf(text.charCodeAt(at));
  return kind === Kind.mark || (kind === Kind.half && MARK.test(String.fromCodePoint(text.codePointAt(at)!)));
};

const lengthAt = (text: string, at: number) => (text.codePointAt(at)! > 0xffff ? 2 : 1);

/** Where each unit of the normalised text comes from. */
interface Places {
  starts: number[];
  ends: number[];
}

/**
 * The normalised text as it is put together. A class and not functions inside `walk`: the server runs
 * through tsx, which names every function each time it is made, and that is slow for thousands of posts.
 */
class Output {
  text = '';
  /** Up to where the original is in `text`. */
  done = 0;
  endsInSpace = false;

  constructor(
    readonly original: string,
    readonly places?: Places,
  ) {}

  /** The characters that stay as they are, up to `to`. */
  keep(to: number): void {
    if (to <= this.done) return;
    if (this.places) {
      for (let i = this.done; i < to; i++) {
        this.places.starts.push(i);
        this.places.ends.push(i + 1);
      }
    }
    this.text += this.original.slice(this.done, to);
    this.endsInSpace = this.original.charCodeAt(to - 1) === 32;
    this.done = to;
  }

  /** `piece` in the place of what stands from `start` to before `end`. */
  add(piece: string, start: number, end: number): void {
    this.keep(start);
    this.done = end;
    if (this.endsInSpace && piece.charCodeAt(0) === 32) piece = piece.slice(1);
    if (piece === '') return;
    if (this.places) {
      for (let i = 0; i < piece.length; i++) {
        this.places.starts.push(start);
        this.places.ends.push(end);
      }
    }
    this.text += piece;
    this.endsInSpace = piece.charCodeAt(piece.length - 1) === 32;
  }

  /** The last two units of the text up to `at`. */
  before(at: number): string {
    return at > this.done ? this.original.slice(Math.max(this.done, at - 2), at) : this.text.slice(-2);
  }
}

function walk(original: string, places?: Places): string {
  const out = new Output(original, places);
  const { length } = original;
  for (let i = 0; i < length; ) {
    const code = original.charCodeAt(i);
    if (code === 32) {
      // A second space in a row is left out.
      if (i > out.done ? original.charCodeAt(i - 1) === 32 : out.endsInSpace) out.add('', i, i + 1);
      i++;
      continue;
    }
    // The usual case, decided without a call: a plain character that no combining sign follows.
    if (kinds[code] === Kind.plain) {
      const after = kinds[original.charCodeAt(i + 1) | 0];
      if (after === Kind.plain || after === Kind.other) {
        i++;
        continue;
      }
    }
    const kind = kindOf(code);
    let end = i + (kind === Kind.half ? lengthAt(original, i) : 1);
    const marked = markAt(original, end);
    if (kind === Kind.plain && !marked) {
      i = end;
      continue;
    }
    while (markAt(original, end)) end += lengthAt(original, end);
    if (kind === Kind.other && !marked) {
      // A joiner is invisible, except where it makes one emoji of two.
      const stays = code === 0x200d && joinsEmoji(out.before(i), original, i);
      out.add(stays ? JOINER : single[code]!, i, end);
    } else {
      out.add(lookUp(original.slice(i, end)), i, end);
    }
    i = end;
  }
  out.keep(length);
  return out.text;
}

export function normalise(original: string): string {
  return walk(original);
}

export interface NormalisedText {
  text: string;
  /** The place in the original of what stands from `start` to before `end` in the normalised text. */
  original(start: number, end: number): [start: number, end: number];
}

/** As `normalise`, with the way back to the original, to mark there what was found. */
export function normaliseWithPlaces(original: string): NormalisedText {
  const places: Places = { starts: [], ends: [] };
  const text = walk(original, places);
  return { text, original: (start, end) => [places.starts[start]!, places.ends[end - 1]!] };
}
