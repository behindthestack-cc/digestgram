// What a finding takes in a reader's answer, and how many a comment is taken to give by its length:
// for an estimate before anything is read (estimate.ts), and to see what a trial's own numbers say of
// other comments than those it read (fromTrial.ts).

import { tokensBy, type TokensPerLetter } from '../selections/estimate.js';

/** Tokens per letter of a chat model, measured: 41 requests of 2,900 to 21,600 tokens. Jev's differ (selections/estimate.ts). */
const CHAT_TOKENS: TokensPerLetter = { latin: 0.3, cyrillic: 0.37, arabic: 0.62, other: 0.7 };
export const chatTokens = (text: string): number => tokensBy(CHAT_TOKENS, text);

interface Written {
  quote: string;
  translation: string;
  values: { value: string }[];
}

/** The tokens of a finding as a reader writes it, of the post or the comment with this number. */
export function findingTokens(columns: { name: string }[], { quote, translation, values }: Written, at: { post: number; comment?: number }): number {
  const named = Object.fromEntries(columns.map((c, i) => [c.name, values[i]?.value ?? '']));
  return chatTokens(JSON.stringify({ ...at, quote, translation, values: named }));
}

/**
 * The findings of a comment with words, by its length in characters (#125). Measured on one set, 74
 * comments under 3 posts, with two wordings of the prompt: 0.92 and 1.18 findings each in the trials,
 * 1.31 and 1.18 in the questions. By length they are known for the question with 1.31. Being one set,
 * the ends are wide: about half and one and a half to twice of that.
 */
const BY_LENGTH = [
  { under: 100, low: 0.4, measured: 0.9, high: 1.8 },
  { under: 401, low: 0.6, measured: 1.2, high: 2.4 },
  { under: Infinity, low: 1.8, measured: 3.9, high: 6 },
];

export const findingsByLength = ({ text }: { text: string }, which: 'low' | 'measured' | 'high'): number =>
  BY_LENGTH.find((b) => text.length < b.under)![which];
