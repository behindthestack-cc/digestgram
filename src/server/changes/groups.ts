// The posts of one group of a comparison (#163): which collection holds them, and which rows.

import { splitGroup, sideOfGroup, type KeptGroup, type SideName } from '../../shared/changes.js';
import type { Id } from '../../shared/types.js';
import type { Compared } from './compare.js';
import { areOf, askedTheSame, keptPosts } from './selections.js';

export interface Group {
  side: SideName;
  collectionId: Id;
  ids: number[];
}

export type GroupResult = { ok: true; group: Group } | { ok: false; error: string };

/** `pair` names the two selections, which a group of what they kept needs. */
export function groupOf(compared: Compared, key: string, pair?: [Id, Id]): GroupResult {
  const { group, reason } = splitGroup(key);
  const side = sideOfGroup(key);
  const collectionId = compared[side].row.id;
  const { groups } = compared;
  const made = (ids: number[]): GroupResult => ({ ok: true, group: { side, collectionId, ids } });
  switch (group) {
    case 'new':
      return made(groups.new);
    case 'gone':
      return made(groups.gone);
    case 'edited':
      return made(groups.edited.map(([, later]) => later));
    case 'same':
      return made(groups.same.map(([, later]) => later));
    case 'nc-earlier':
    case 'nc-later':
      return made([...groups.notComparable[side]].filter(([, why]) => !reason || why === reason).map(([id]) => id));
  }
  if (!pair || !areOf(compared, ...pair)) return { ok: false, error: 'Choose one selection of each of the two collections.' };
  if (!askedTheSame(...pair)) return { ok: false, error: 'The two selections didn’t ask the same, so nothing is said to be new among what they kept.' };
  return made(keptPosts(compared, ...pair).groups[group as KeptGroup]);
}
