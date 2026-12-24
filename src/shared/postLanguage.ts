// The language of a text, Persian too: the app's detector knows only the languages of a digest.

import { detectConfidently } from './languages.js';

const count = (text: string, re: RegExp): number => (text.match(re) ?? []).length;

/** A post's language, or null when unclear. */
export function postLanguage(input: string): string | null {
  const text = input.replace(/https?:\/\/\S+|t\.me\/\S+|@\w+/gi, ' ');
  const arabicScript = count(text, /\p{Script=Arabic}/gu);
  if (arabicScript > count(text, /\p{L}/gu) / 2) {
    // Letters only Persian uses against letters (and letter forms) only Arabic uses.
    return count(text, /[پچژگیک]/g) > count(text, /[يكةىأإ]/g) ? 'fa' : null;
  }
  return detectConfidently(text);
}
