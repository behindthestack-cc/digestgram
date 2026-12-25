// The warnings of combining and refreshing (#165): what is unusual, why it matters and what to try,
// with a link to where that is done. Their limits stand in LIMITS. None of them disables anything, and
// none is given where nothing can be done about it.

import type { CombineOperation } from './combine.js';
import type { PartState } from './collections.js';
import { formatNumber } from './format.js';
import type { Id } from './types.js';
import { SHARE_FROM } from './origin.js';
import { QUIETER_WORDS } from './originWords.js';
import { LIMITS } from './warnings.js';
import { countWords } from './words.js';

export interface Notice {
  kind: 'uneven_time' | 'uneven_size' | 'nearly_same' | 'incomplete';
  title: string;
  unusual: string;
  meaning: string;
  tryThis: string;
  link?: { href: string; label: string };
}

const SHARES_NOT_COUNTS = 'Compare shares, not counts.';
/** Apart from its sentence, or a number after a name that runs from the right would stand before it. */
const quoted = (name: string) => `“\u2068${name}\u2069”`;
const toProject = (projectId: Id) => ({ href: `#/project/${projectId}`, label: 'Open the project' });

/** `shared` is how much of the time that any of them covers all cover; null where a window is unknown. A file has no project to lead to. */
export function unevenTime(shared: number | null, projectId?: Id): Notice | null {
  if (shared === null || shared >= LIMITS.sharedTimeShare) return null;
  return {
    kind: 'uneven_time',
    title: 'The collections cover different times',
    unusual: `Of the time that any of them covers, only ${Math.floor(shared * 100)} % is covered by all.`,
    meaning: `${QUIETER_WORDS} A difference between them can then be one of time and not of sources.`,
    ...(projectId
      ? { tryThis: `${SHARES_NOT_COUNTS} To compare counts, walk again from the project with the same window and merge that collection instead.`, link: toProject(projectId) }
      : { tryThis: SHARES_NOT_COUNTS }),
  };
}

/** The posts of each part or side that is compared; one without a post is compared with nothing. */
export function unevenSize(sides: readonly { name: string; posts: number }[]): Notice | null {
  const bySize = sides.filter((s) => s.posts > 0).sort((a, b) => b.posts - a.posts);
  const [most, least] = [bySize[0], bySize.at(-1)];
  if (!most || !least || most.posts <= LIMITS.sizeTimes * least.posts) return null;
  return {
    kind: 'uneven_size',
    title: 'One is far larger than the other',
    unusual: `${quoted(most.name)} has ${countWords(most.posts, 'post')} and ${quoted(least.name)} ${formatNumber(least.posts)}: more than ${LIMITS.sizeTimes} times as many.`,
    meaning: 'The larger one has more of almost everything for that reason alone.',
    tryThis: least.posts < SHARE_FROM ? `The smaller one has too few posts for a share (under ${SHARE_FROM}): read them instead of comparing.` : SHARES_NOT_COUNTS,
  };
}

export interface Original {
  id: Id;
  name: string;
  /** The posts it kept. */
  kept: number;
  /** It is still there to be opened. */
  exists: boolean;
}

/**
 * A combination holds the posts of an original that it is inside of, or is held by. How much of the
 * posts of both is the same is then the smaller number against the larger one.
 */
export function nearlySame(operation: CombineOperation, size: number, originals: [Original, Original]): Notice | null {
  const [a, b] = originals;
  const related: Original[] = {
    either: [a, b],
    both: [a, b],
    first_not_second: [a],
    only_first: [a],
    only_second: [b],
    no_answer: [],
    neither: [],
  }[operation];
  const near = related.filter((o) => o.exists && size > 0 && Math.min(size, o.kept) >= LIMITS.nearlySameShare * Math.max(size, o.kept));
  const first = near[0];
  if (!first) return null;
  const names = near.map((o) => quoted(o.name)).join(' and ');
  return {
    kind: 'nearly_same',
    title: `Nearly the same as ${names}`,
    unusual: `At least ${Math.round(LIMITS.nearlySameShare * 100)} % of the posts of this combination and of ${names} are the same.`,
    meaning: 'What is read or asked of it says almost nothing that the original wouldn’t.',
    tryThis: `Use ${quoted(first.name)} itself, or combine the two another way to see where they differ.`,
    link: { href: `#/selection/${first.id}`, label: `Open ${quoted(first.name)}` },
  };
}

/** Before a refresh of a collection whose reading, or a part's, didn't finish. */
export function incompleteOld(status: PartState, projectId: Id): Notice | null {
  if (status !== 'incomplete') return null;
  return {
    kind: 'incomplete',
    title: 'This collection is incomplete',
    unusual: 'Not everything was read for it: a reading was cancelled, failed or was interrupted.',
    meaning: 'What it never read can’t be compared, so what changed there stays unknown.',
    tryThis: 'Refresh it all the same, or walk again from the project and refresh that collection later.',
    link: toProject(projectId),
  };
}

interface Reading {
  id: Id;
  incomplete: boolean;
}

/** Beside what changed between two collections. */
export function incompleteChanges(earlier: Reading, later: Reading, projectId: Id): Notice[] {
  if (!earlier.incomplete && !later.incomplete) return [];
  const both = earlier.incomplete && later.incomplete;
  return [
    {
      kind: 'incomplete',
      title: both ? 'Both collections are incomplete' : `The ${earlier.incomplete ? 'earlier' : 'later'} collection is incomplete`,
      unusual: `Not everything was read for ${both ? 'them' : 'it'}.`,
      meaning: 'Posts of channels that weren’t read aren’t counted as missing or new, so there may be changes that this page can’t show.',
      ...(earlier.incomplete
        ? { tryThis: 'For a full comparison, walk again from the project and refresh that collection later.', link: toProject(projectId) }
        : { tryThis: 'Refresh the earlier collection again for a full comparison.', link: { href: `#/collection/${earlier.id}/refresh`, label: 'Refresh the earlier one again' } }),
    },
  ];
}
