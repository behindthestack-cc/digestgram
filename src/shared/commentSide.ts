// The side of a comment towards its post (#125), as Jev judged the whole comment against the post and as
// the rules of the comment set count it (commentNumbers.ts). No reader and no writer works it out.

import { reactionOf, reactionParts, type ReactionPart, type Stance } from './commentNumbers.js';

/** `none`: not judged, such as no answer, not asked, a post without text, and the channel, admins and bots. */
export const SIDES = ['support', 'oppose', 'mixed', 'unrelated', 'unsure', 'none'] as const;
export type Side = Stance | 'unsure' | 'none';

/** How many comments of each side. */
export type SideCounts = Record<Side, number>;

/** One letter for each, in the snapshot of an analysis. */
const LETTERS: Record<Side, string> = { support: 's', oppose: 'o', mixed: 'm', unrelated: 'u', unsure: 'q', none: '-' };
const OF_LETTER = new Map(Object.entries(LETTERS).map(([side, letter]) => [letter, side as Side]));

export const sideLetters = (sides: readonly Side[]): string => sides.map((s) => LETTERS[s]).join('');
export const sidesOfLetters = (letters: string): Side[] => [...letters].map((l) => OF_LETTER.get(l) ?? 'none');

export function countSides(sides: Iterable<Side>): SideCounts {
  const counts: SideCounts = { support: 0, oppose: 0, mixed: 0, unrelated: 0, unsure: 0, none: 0 };
  for (const side of sides) counts[side]++;
  return counts;
}

/** The parts of the judged ones, with shares only where the page of the set gives them. */
export function sideParts({ support, oppose, mixed, unrelated, unsure }: SideCounts): ReactionPart[] {
  return reactionParts({ ...reactionOf([], { postHasText: true, hostileFrom: 1, sureFrom: 0 }), support, oppose, mixed, unrelated, unsure });
}

/** The side of one comment, as a table, a dialog and a file say it: of the whole comment, not of a quote. */
export const SIDE_WORDS: Record<Side, string> = {
  support: 'for the post',
  oppose: 'against the post',
  mixed: 'for and against the post',
  unrelated: 'no side on the post',
  unsure: 'unsure',
  none: 'not judged',
};
export const NOT_RECORDED = 'not recorded';

/** The key that a finding is filtered and shown by; a finding of a comment from before sides were stored has none. */
export const sideWords = (side: Side | undefined): string => (side ? SIDE_WORDS[side] : NOT_RECORDED);

export const SIDE_HINT = 'Jev judged the whole comment against its post, not this quote alone.';
