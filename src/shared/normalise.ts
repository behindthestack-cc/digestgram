// Text as a search reads it: two spellings that a reader takes for the same word normalise to the
// same string. Case, accents, the Arabic and Persian forms of a letter, vowel signs, invisible
// characters and the kind of white space don't count. Emoji stay, and й, ї and ґ are letters.
//
// A post is mostly characters that stay as they are, so only the runs of other characters are looked
// at one by one; this is what keeps thousands of posts fast.

/** Characters that normalise to themselves (the space is treated apart). Every other one is looked up. */
const PLAIN =
  '!-@\\[-_a-~«»' +
  'а-яєіїґ' + // Cyrillic
  '\\u060C\\u061B\\u061F\\u0621\\u0627-\\u063A\\u0641\\u0642\\u0644-\\u0648\\u067E\\u0686\\u0698\\u06A9\\u06AF\\u06CC'; // Arabic
/** A run to look at: characters that aren't plain, and spaces that another such character or space follows. */
const RUN = new RegExp(`(?:[^${PLAIN} ]| (?![${PLAIN}]))+`, 'gu');
/** A character with the combining signs on it. */
const CLUSTER = /[^]\p{M}*/gu;

const MARK = /^\p{M}/u;
const INVISIBLE = /\p{Default_Ignorable_Code_Point}/u;
/** The scripts whose combining signs are accents or vowel signs a search does without. */
const SIGNS_DONT_COUNT = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Hebrew}]/u;
/** A sign with nothing to stand on. */
const LOOSE_SIGN = /[̀-֑ͯ-ׇؐ-ًؚ-ٰٟۖ-ۭ࣓-ࣿ]/u;
const APOSTROPHE = /^[`´ʹʻʼ‘’′＇]/u;
const EMOJI_BEFORE_JOINER = /^[\p{Extended_Pictographic}\p{Emoji_Modifier}]/u;
const EMOJI_AFTER_JOINER = /^\p{Extended_Pictographic}/u;
const JOINER = '\u200D';

/** One form for the letters that count as the same. */
const LETTERS: Record<string, string> = {
  ı: 'i',
  ς: 'σ',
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

/** Where each unit of the normalised text comes from. */
interface Places {
  starts: number[];
  ends: number[];
}

function walk(original: string, places?: Places): string {
  let out = '';
  let done = 0;

  /** The plain characters between two runs, which stay as they are. */
  const keep = (to: number) => {
    let from = done;
    if (from < to && original[from] === ' ' && out.endsWith(' ')) from++;
    if (places) {
      for (let i = from; i < to; i++) {
        places.starts.push(i);
        places.ends.push(i + 1);
      }
    }
    out += original.slice(from, to);
    done = to;
  };

  const add = (piece: string, start: number, end: number) => {
    if (piece[0] === ' ' && out.endsWith(' ')) piece = piece.slice(1);
    if (places) {
      for (let i = 0; i < piece.length; i++) {
        places.starts.push(start);
        places.ends.push(end);
      }
    }
    out += piece;
  };

  RUN.lastIndex = 0;
  for (let run = RUN.exec(original); run; run = RUN.exec(original)) {
    let start = run.index;
    const end = start + run[0].length;
    // A combining sign belongs to the plain letter before it.
    if (start > done && MARK.test(String.fromCodePoint(original.codePointAt(start)!))) start--;
    keep(start);
    CLUSTER.lastIndex = 0;
    const text = original.slice(start, end);
    for (let match = CLUSTER.exec(text); match; match = CLUSTER.exec(text)) {
      const cluster = match[0];
      const at = start + match.index;
      // A joiner is invisible, except where it makes one emoji of two.
      const joinsEmoji =
        cluster === JOINER &&
        EMOJI_BEFORE_JOINER.test(Array.from(out.slice(-2)).pop() ?? '') &&
        EMOJI_AFTER_JOINER.test(original.slice(at + 1, at + 3));
      add(joinsEmoji ? JOINER : lookUp(cluster), at, at + cluster.length);
    }
    done = end;
  }
  keep(original.length);
  return out;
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
