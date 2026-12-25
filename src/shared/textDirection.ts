// Which way a text stands that a model wrote (#162). The browser's "auto" goes by the first letter
// with a direction, so that an English sentence beginning with a Persian name stood right to left.
// Posts, comments, quotes, names and what a user typed keep "auto".

import { matchLanguageName } from './languages.js';

export type Direction = 'ltr' | 'rtl';

/** Languages written from the right, by the names a user or a model may give. The app's own table has none. */
const FROM_THE_RIGHT = /(?<![\p{L}])(persian|farsi|arabic|hebrew|urdu|fa|ar|he|ur|فارسی|العربية|عربي|עברית|اردو|персидск\p{L}*|арабск\p{L}*|иврит\p{L}*)(?![\p{L}])/iu;
const RIGHT_TO_LEFT = /(?=\p{L})[\p{Script=Arabic}\p{Script=Hebrew}]/gu;
/** Their letters say nothing of the language around them, and a digest links a post in nearly every sentence. */
const ADDRESSES = /(?:https?:\/\/|t\.me\/)[^\s)]+|@\w+/g;

/** The direction of a language the app knows by this name; null for any other, such as "auto", and where two of different directions are named. */
function directionOfLanguage(language: string): Direction | null {
  const fromTheLeft = matchLanguageName(language).status !== 'unknown';
  // A code counts only when it is all there is: "he" and "ar" are words of other languages.
  const found = FROM_THE_RIGHT.exec(language)?.[0];
  const fromTheRight = found !== undefined && (found.length > 2 || found === language.trim());
  return fromTheLeft === fromTheRight ? null : fromTheRight ? 'rtl' : 'ltr';
}

/**
 * The direction expected, unless four in five letters are of the other: then the text isn't in that
 * language, and at most names a few things in it. With none expected, that of most letters.
 */
export function directionOf(text: string, expected: Direction | null): Direction {
  const words = text.replace(ADDRESSES, ' ');
  const letters = words.match(/\p{L}/gu)?.length ?? 0;
  if (letters === 0) return 'ltr';
  const fromTheRight = words.match(RIGHT_TO_LEFT)?.length ?? 0;
  if (expected === 'ltr') return fromTheRight * 5 >= letters * 4 ? 'rtl' : 'ltr';
  if (expected === 'rtl') return (letters - fromTheRight) * 5 >= letters * 4 ? 'ltr' : 'rtl';
  return fromTheRight * 2 > letters ? 'rtl' : 'ltr';
}

/** That of a text a model wrote in this language; where the app doesn't know the language, the letters decide. */
export const modelTextDirection = (text: string, language?: string | null): Direction => directionOf(text, language ? directionOfLanguage(language) : null);
