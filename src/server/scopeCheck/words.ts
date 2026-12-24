// The search words of a scope check: the check by code of what a model or the user wrote. A word is
// searched as the search of 0.5.0 normalises it, and every character of it is an ordinary letter.

import { normalise } from '../../shared/normalise.js';
import { MAX_SUGGESTED_WORDS, MAX_WORD_LENGTH } from '../../shared/scopeSearch.js';

/** What a word is searched as; two words with the same term are one. */
export const searchTerm = (word: string): string => normalise(word).trim();

/** Soft hyphen, zero-width space, word joiner, byte order mark and all direction marks. The joiners stay: Persian needs them. */
const UNSEEN = /[­؜​‎‏‪-‮⁠-⁩﻿]/g;

export const plainWord = (word: string): string =>
  word
    .replace(UNSEEN, '')
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .trim();

/** Two letters match everything in an alphabet with many short words; other scripts have good words of two. */
const fewest = (term: string): number => (/[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u.test(term) ? 3 : 2);

/** Each word once, without empty ones, at most `most` of them. */
export function uniqueWords(words: unknown[], most: number): string[] {
  const out = new Map<string, string>();
  for (const value of words) {
    if (typeof value !== 'string') continue;
    const word = plainWord(value);
    const term = searchTerm(word);
    if (term === '' || word.length > MAX_WORD_LENGTH || out.has(term)) continue;
    out.set(term, word);
    if (out.size >= most) break;
  }
  return [...out.values()];
}

/** The words of a model's answer that can stand. */
export const checkWords = (words: unknown[]): string[] =>
  uniqueWords(words, Infinity)
    .filter((word) => [...searchTerm(word)].length >= fewest(searchTerm(word)))
    .slice(0, MAX_SUGGESTED_WORDS);
