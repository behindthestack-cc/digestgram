// The short names of the parts of a merged collection (#159). They stand in lists, files and requests,
// so they are kept in one line, without marks that would turn the text around them.

import { MAX_SHORT_NAME } from './merge.js';
import { inOneLine, plain, UNSEEN } from './commentQuestions.js';
import type { Combination } from './combine.js';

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

const CLOSERS: Record<string, string> = { '“': '”', '„': '“”', '«': '»', '(': ')' };

/** The signs that close what this text leaves open, the innermost first. */
function closing(characters: string[]): string[] {
  const open: string[] = [];
  for (const c of characters) {
    if (open.at(-1)?.includes(c)) open.pop();
    else if (CLOSERS[c]) open.push(CLOSERS[c]);
    else if (c === '"') open.push(c);
  }
  return open.reverse().map((closers) => closers[0]!);
}

/** What a cut name must not end with: a dash, a comma or an opening quotation mark leads to what is gone. */
const DANGLING = /[\s\p{Pd}\p{Ps}\p{Pi}"+&,;:،؛·…]+$/u;

/** A name in so many characters at most: as it is, or its first whole words with “…”. A word is cut only where little would be left. */
function shortened(name: string, room: number): string {
  const characters = seen(name);
  if (characters.length <= room) return name;
  for (let length = room - 1; ; length--) {
    const space = characters.slice(0, length + 1).findLastIndex((c) => /\s/.test(c));
    const words = characters.slice(0, space >= length / 2 ? space : length).join('').replace(DANGLING, '');
    const made = `${words}…${closing(seen(words)).join('')}`;
    if (seen(made).length <= room || length <= 1) return made;
  }
}

/** The short name of a combined selection that nobody named: how it was made, with a part of both short names. */
export function shortCombination({ operation, sides }: Combination): string {
  const [first, second] = sides.map((s) => s.shortName) as [string, string];
  const [before, between, a, b] = {
    either: ['', ' or ', first, second],
    both: ['', ' and ', first, second],
    first_not_second: ['', ', not ', first, second],
    only_first: ['', ', not ', first, second],
    only_second: ['', ', not ', second, first],
    no_answer: ['no answer in ', ' or ', first, second],
    neither: ['neither ', ' nor ', first, second],
  }[operation] as [string, string, string, string];
  const room = MAX_SHORT_NAME - before.length - between.length;
  const half = Math.floor(room / 2);
  // What one doesn't need is the other's.
  const roomBeside = (other: string) => Math.max(half, room - seen(other).length);
  return `${before}${shortened(a, roomBeside(b))}${between}${shortened(b, roomBeside(a))}`;
}

/** Short names to start with, made of these: in whole words, and numbered where two would look the same. */
export function suggestedShortNames(names: string[]): string[] {
  const taken = new Set<string>();
  return names.map((name, i) => {
    const whole = tidyShortName(name) || `Collection ${i + 1}`;
    for (let n = 1; ; n++) {
      const suffix = n === 1 ? '' : ` ${n}`;
      const made = shortened(whole, MAX_SHORT_NAME - suffix.length) + suffix;
      if (taken.has(plain(made))) continue;
      taken.add(plain(made));
      return made;
    }
  });
}
