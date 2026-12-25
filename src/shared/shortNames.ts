// The short names of the parts of a merged collection (#159). They stand in lists, files and requests,
// so they are kept in one line, without marks that would turn the text around them.

import { MAX_SHORT_NAME } from './merge.js';
import { inOneLine, plain, UNSEEN } from './commentQuestions.js';

const SOMETHING_TO_SEE = /[^\p{C}\p{Z}]/u;

let graphemes: Intl.Segmenter | undefined;

/** The characters of a text as a reader counts them: an emoji of several signs is one. */
const seen = (text: string): string[] =>
  [...(graphemes ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' })).segment(text)].map((s) => s.segment);

/** A short name as it is kept; empty when it shows nothing. */
export function tidyShortName(typed: string): string {
  const name = inOneLine(typed.replace(UNSEEN, ''));
  return SOMETHING_TO_SEE.test(name) ? name : '';
}

/** Why these tidied names can't be used; null when they can. `of` is what they name. */
export function shortNamesProblem(names: string[], of: 'part' | 'selection' | 'collection' = 'part'): string | null {
  if (names.includes('')) return `Give each ${of} a short name.`;
  const long = names.find((n) => seen(n).length > MAX_SHORT_NAME);
  if (long) return `A short name can have at most ${MAX_SHORT_NAME} characters; “${seen(long).slice(0, 20).join('')}…” has ${seen(long).length}.`;
  if (new Set(names.map(plain)).size < names.length) return `Give each ${of} a different short name; capitals don’t make them different.`;
  return null;
}

/** Short names to start with, made of these: cut to length, and numbered where two would look the same. */
export function suggestedShortNames(names: string[]): string[] {
  const taken = new Set<string>();
  return names.map((name, i) => {
    const characters = seen(tidyShortName(name) || `Collection ${i + 1}`);
    for (let n = 1; ; n++) {
      const suffix = n === 1 ? '' : ` ${n}`;
      const made = characters.slice(0, MAX_SHORT_NAME - suffix.length).join('').trim() + suffix;
      if (taken.has(plain(made))) continue;
      taken.add(plain(made));
      return made;
    }
  });
}
