// What the two compared selections and their groups are called.

import { formatDateTime } from '../ui';
import { selectionName } from '../names';
import type { CompareGroup } from '../../shared/postPages';

export const SIDES = ['first', 'second'] as const;

/** A selection's name, or its kind, and when it was made: two can have the same name. */
export const comparedName = (s: { name?: string | null; runId: string | null; createdAt: string }): string =>
  `${selectionName({ name: s.name ?? null, runId: s.runId })}, ${formatDateTime(s.createdAt)}`;

/** `narrow` is for a select, which cuts long text off: first or second then stands before the name. */
export function groupWords(group: CompareGroup, [first, second]: [string, string], narrow = false): string {
  return {
    both: 'In both',
    only_first: narrow ? `Only in the first: ${first}` : `Only in ${first} (first)`,
    only_second: narrow ? `Only in the second: ${second}` : `Only in ${second} (second)`,
    no_answer: 'Without an answer in at least one',
    neither: 'In neither',
  }[group];
}
