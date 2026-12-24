// What the two compared selections and their groups are called.

import { formatDateTime } from '../ui';
import { selectionName } from '../names';
import type { CompareGroup } from '../../shared/postPages';

export const SIDES = ['first', 'second'] as const;

/** A selection has no name of its own yet, so its kind and when it was made. */
export const comparedName = (s: { runId: string | null; createdAt: string }): string =>
  `${selectionName(s)}, ${formatDateTime(s.createdAt)}`;

export function groupWords(group: CompareGroup, [first, second]: [string, string]): string {
  return {
    both: 'In both',
    only_first: `Only in ${first} (first)`,
    only_second: `Only in ${second} (second)`,
    no_answer: 'Without an answer in at least one',
    neither: 'In neither',
  }[group];
}
