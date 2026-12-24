// Where a passage may not begin or end: inside a word or a number (#127). "5 boats leave" is not what
// "25 boats leave" says, nor "possible" what "impossible" says.
//
// A word is a run of letters, digits, marks and "_", whatever stands invisibly between them (the
// Persian joiner). An apostrophe or a hyphen between two of them belongs to it ("don't", "l'eau",
// "anti-government"). A number is whole with its separators (1,250, 2.5, 12:30, 10–12, 1 250) and its
// sign (-3). "#", "@", a currency sign, "%" and emoji are beside a word, not part of it.
//
// Scripts without spaces between words (Chinese, Japanese, Thai and their like) have no words to ask
// for: there, only numbers and words in other scripts count.

const INVISIBLE = String.raw`(?![\u{E0020}-\u{E007F}])\p{Default_Ignorable_Code_Point}`;
const NO_SPACE = ['Han', 'Hiragana', 'Katakana', 'Thai', 'Lao', 'Khmer', 'Myanmar'].map((s) => String.raw`\p{Script_Extensions=${s}}`).join('|');
/** What a word or a number can begin with. A mark alone can't: the one of an emoji is no letter. */
const FIRST = String.raw`(?:[\p{N}_]|(?!${NO_SPACE})\p{L})`;
const CHARACTER = String.raw`(?:${FIRST}|(?!${NO_SPACE})\p{M})`;
const GROUP_SPACE = String.raw`[    ]`;

/** What holds two characters of one word or number together. */
const JOIN = [
  String.raw`['’ʼ\-‐‑]`,
  String.raw`(?<=\p{N}\p{M}*)[.,٫٬:/–](?=(?:${INVISIBLE})*\p{N})`,
  // Thousands written with a space: up to three digits, then groups of exactly three.
  String.raw`(?<=(?<![\p{L}\p{N}]|\p{N}[.,٫])\p{N}{1,3}(?:${GROUP_SPACE}\p{N}{3})*)${GROUP_SPACE}(?=\p{N}{3}(?!\p{N}))`,
].join('|');

/** A minus, a plus or a leading decimal point that belongs to the number after it. */
const SIGN = String.raw`(?<![\p{L}\p{M}\p{N}_])[\-−–‒+±.,٫](?=(?:${INVISIBLE})*\p{N})`;

const TOKEN = new RegExp(
  String.raw`(?:${SIGN}(?:${INVISIBLE})*)?${FIRST}(?:(?:${INVISIBLE})*(?:(?:${JOIN})(?:${INVISIBLE})*)?${CHARACTER})*`,
  'gu',
);

/** The places in the text that lie inside a word or a number. */
export function insideWords(text: string): Set<number> {
  const inside = new Set<number>();
  for (const { 0: token, index } of text.matchAll(TOKEN)) {
    for (let at = index + 1; at < index + token.length; at++) inside.add(at);
  }
  return inside;
}
