// Which way a text stands that a model wrote (#162). The browser's "auto" goes by the first letter
// with a direction, so that an English sentence beginning with a Persian name stood right to left.
// Posts, comments, quotes, names and what a user typed keep "auto".

import { matchLanguageName } from './languages.js';

export type Direction = 'ltr' | 'rtl';

/** Languages written from the right, by the names a user or a model may give. The app's own table has none. */
const FROM_THE_RIGHT = /(?<![\p{L}])(persian|farsi|arabic|hebrew|urdu|fa|ar|he|ur|فارسی|العربية|عربي|עברית|اردو|персидск\p{L}*|арабск\p{L}*|иврит\p{L}*)(?![\p{L}])/iu;
const RIGHT_TO_LEFT = /(?=\p{L})[\p{Script=Arabic}\p{Script=Hebrew}]/gu;

/** The direction of a language the app knows by this name; null for any other, such as "auto". */
function directionOfLanguage(language: string): Direction | null {
  if (matchLanguageName(language).status === 'match') return 'ltr';
  // A code counts only when it is all there is: "he" and "ar" are words of other languages.
  const found = FROM_THE_RIGHT.exec(language)?.[0];
  return found && (found.length > 2 || found === language.trim()) ? 'rtl' : null;
}

/** That of the answer's language where the app knows it, else that of most of the text's letters. */
export function modelTextDirection(text: string, language?: string | null): Direction {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  if (letters === 0) return 'ltr';
  return (language ? directionOfLanguage(language) : null) ?? ((text.match(RIGHT_TO_LEFT)?.length ?? 0) * 2 > letters ? 'rtl' : 'ltr');
}
