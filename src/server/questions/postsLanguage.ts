// The language most of a selection's posts are written in. It is told once, by code: readers see only
// their own part, which is often one channel, and each would come to a language of its own.

import { atOnce, type Turns } from '../readers/turns.js';
import { detectConfidently, LANGUAGES } from '../../shared/languages.js';

/** Enough of a post to tell its language by. */
const SAMPLE = 1000;

const LINKS = /https?:\/\/\S+|t\.me\/\S+|@\w+/gi;
const TABLE_SCRIPTS = /[\p{Script=Latin}\p{Script=Cyrillic}]/gu;
// Letters that Persian and Arabic write differently, and those that neither has: Urdu, Kurdish.
const PERSIAN = /[پچژگکی]/g;
const ARABIC = /[ةكيىأإ]/g;
const NEITHER = /[ٹڈڑںےہێۆڕڵە]/;

/** A post in a language that has no name here. */
const OTHER = 'other';

const count = (text: string, letters: RegExp): number => text.match(letters)?.length ?? 0;

/** The language's English name, `OTHER`, or null when the post doesn't show it. */
function languageOf(post: string): string | null {
  const text = post.slice(0, SAMPLE).replace(LINKS, ' ');
  if (count(text, TABLE_SCRIPTS) * 2 >= count(text, /\p{L}/gu)) {
    const code = detectConfidently(text);
    return code && LANGUAGES[code].label;
  }
  if (!/\p{Script=Arabic}/u.test(text) || NEITHER.test(text)) return OTHER;
  const lead = count(text, PERSIAN) - count(text, ARABIC);
  return lead > 0 ? 'Persian' : lead < 0 ? 'Arabic' : null;
}

/** Null when no post shows its language, or most are in one that has no name here. */
export const mostWrittenIn = (posts: string[]): string | null => atOnce(languageOfMost(posts));

export function* languageOfMost(posts: string[]): Turns<string | null> {
  const counts = new Map<string, number>();
  for (const post of posts) {
    const language = languageOf(post);
    if (language) counts.set(language, (counts.get(language) ?? 0) + 1);
    yield;
  }
  const most = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  return most === undefined || most === OTHER ? null : most;
}
