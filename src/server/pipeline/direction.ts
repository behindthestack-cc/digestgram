// Which way a text runs: a digest in Persian, Arabic or Hebrew is laid out from the right.

const RIGHT_TO_LEFT = /[\p{Script=Arabic}\p{Script=Hebrew}]/gu;
const LETTERS = /\p{L}/gu;
/** Letters that Persian has and Arabic doesn't. */
const PERSIAN_ONLY = /[پچژگکی]/u;

const count = (text: string, of: RegExp): number => text.match(of)?.length ?? 0;

/** Whether any part of a name or a text is right-to-left, so that it can pull what stands beside it. */
export const isRightToLeft = (text: string): boolean => text.search(RIGHT_TO_LEFT) >= 0;

/** The language of a text that is mostly right-to-left, by its letters; null for any other. */
export function rtlLanguageOf(text: string): 'fa' | 'ar' | 'he' | null {
  const letters = count(text, LETTERS);
  if (letters === 0 || count(text, RIGHT_TO_LEFT) * 2 <= letters) return null;
  if (/\p{Script=Hebrew}/u.test(text)) return 'he';
  return PERSIAN_ONLY.test(text) ? 'fa' : 'ar';
}
