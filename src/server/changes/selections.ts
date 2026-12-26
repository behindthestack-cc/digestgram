// What two selections of two collections of a line kept (#163). Only where both asked the same is
// anything said to be new among the kept; a post judged otherwise with the same text stands apart.

import { setImmediate } from 'node:timers/promises';
import { sidePosts } from '../db/combined.js';
import { keyOf } from '../db/postKey.js';
import { commentSetsOfSelection, commentSetView } from '../db/comments.js';
import { lineBefore } from '../db/refreshLine.js';
import { selectionRecord, selectionSnapshot } from '../db/selections.js';
import { sideRow } from '../combined/sides.js';
import { compareSnapshots } from '../../shared/snapshotCompare.js';
import { hasNoCriteria } from '../../shared/madeFrom.js';
import { addReactions } from '../../shared/commentNumbers.js';
import { askedWords } from '../../shared/commentSetWords.js';
import { askedOf, KEPT_GROUPS, QUESTION_FIELDS, recordedText, type Asked, type CommentsSide, type ComparedPick, type KeptGroup, type SelectionChanges, type SelectionChoices } from '../../shared/changes.js';
import type { Id } from '../../shared/types.js';
import type { Compared } from './compare.js';
import { getDb, type Row } from '../sqlite.js';

function pick(id: Id): ComparedPick {
  const row = sideRow(id)!;
  const made = getDb().prepare('SELECT created_at FROM selections WHERE id = ?').get(id) as Row;
  return { id, name: row.name, createdAt: made.created_at as string };
}

/** The finished selections of a collection, the oldest first. */
function idsOf(collectionId: Id): Id[] {
  const rows = getDb().prepare("SELECT id FROM selections WHERE collection_id = ? AND status <> 'being_made' ORDER BY created_at, rowid").all(collectionId) as Row[];
  return rows.map((r) => r.id as string);
}

export function selectionChoices(compared: Compared): SelectionChoices {
  const earlier = idsOf(compared.earlier.row.id).map(pick);
  const known = new Set(earlier.map((s) => s.id));
  const later = idsOf(compared.later.row.id).map((id): ComparedPick => {
    const of = (lineBefore('selection', id).before ?? []).find((before) => known.has(before));
    return { ...pick(id), ...(of ? { refreshOf: of } : {}) };
  });
  return { earlier, later };
}

/** Whether both selections are of the two collections, the first of the earlier one. */
export const areOf = (compared: Compared, first: Id, second: Id): boolean =>
  selectionRecord(first)?.collectionId === compared.earlier.row.id && selectionRecord(second)?.collectionId === compared.later.row.id;

/** What the two asked, as far as their snapshots say. */
export const askedBy = (first: Id, second: Id): Asked => askedOf(selectionSnapshot(first), selectionSnapshot(second));

export interface KeptPosts {
  /** Rows: of the later collection for `now-`, of the earlier one for `lost-`. */
  groups: Record<KeptGroup, number[]>;
  keptFirst: number;
  keptSecond: number;
}

export function keptPosts(compared: Compared, first: Id, second: Id): KeptPosts {
  const [a, b] = [first, second].map(sidePosts);
  const keptIn = (side: ReturnType<typeof sidePosts>, key: string) => side.get(key)?.state === 'kept';
  const groups = Object.fromEntries(KEPT_GROUPS.map((g) => [g, [] as number[]])) as Record<KeptGroup, number[]>;
  const { groups: found } = compared;
  const keys = (posts: typeof compared.earlier.reading.posts) => new Map(posts.map((p) => [p.id, keyOf(p.channel, p.msgId)]));
  const [before, now] = [keys(compared.earlier.reading.posts), keys(compared.later.reading.posts)];

  /** A post that both collections hold, or one that only one of them does. */
  const sort = (earlierId: number | null, laterId: number | null, what: 'new' | 'edited' | 'otherwise' | 'uncomparable' | 'gone') => {
    const was = earlierId !== null && keptIn(a!, before.get(earlierId)!);
    const is = laterId !== null && keptIn(b!, now.get(laterId)!);
    if (is && !was && what !== 'gone') groups[`now-${what}`].push(laterId!);
    if (was && !is && what !== 'new') groups[`lost-${what}`].push(earlierId!);
  };
  for (const id of found.new) sort(null, id, 'new');
  for (const id of found.gone) sort(id, null, 'gone');
  for (const [e, l] of found.edited) sort(e, l, 'edited');
  for (const [e, l] of found.same) sort(e, l, 'otherwise');
  for (const id of found.notComparable.earlier.keys()) sort(id, null, 'uncomparable');
  for (const id of found.notComparable.later.keys()) sort(null, id, 'uncomparable');
  const count = (side: ReturnType<typeof sidePosts>) => [...side.values()].filter((p) => p.state === 'kept').length;
  return { groups, keptFirst: count(a!), keptSecond: count(b!) };
}

function commentsOf(selectionId: Id): CommentsSide | null {
  const sets = commentSetsOfSelection(selectionId).filter((s) => s.status !== 'being_made');
  const newest = sets[0];
  if (!newest) return null;
  const view = commentSetView(newest.id)!;
  const sum = addReactions(view.posts.map((p) => p.reaction));
  return {
    setId: newest.id,
    createdAt: newest.createdAt,
    asked: askedWords(newest.settings),
    fetched: newest.comments,
    exist: view.exist,
    existOpen: view.existOpen,
    sets: sets.length,
    judged: sum.judged,
    counts: { support: sum.support, oppose: sum.oppose, mixed: sum.mixed, unrelated: sum.unrelated, unsure: sum.unsure, hostile: sum.hostile, hostileOf: sum.hostileOf },
  };
}

const OF_QUESTION = new Set<string>(QUESTION_FIELDS);

/**
 * What differs between the settings of the two; nothing where one has no criteria to compare. A value of
 * the question that not both recorded is listed as not known, whatever stands in for it.
 */
function differences(first: Id, second: Id, same: boolean): SelectionChanges['differs'] {
  const [a, b] = [selectionSnapshot(first), selectionSnapshot(second)];
  if (hasNoCriteria(a) || hasNoCriteria(b)) return [];
  return compareSnapshots(a, b)
    .map((f) => {
      if (same || !OF_QUESTION.has(f.key)) return f;
      const key = f.key as (typeof QUESTION_FIELDS)[number];
      return recordedText(a, key) === undefined || recordedText(b, key) === undefined ? { ...f, status: 'unknown' as const } : f;
    })
    .filter((f) => f.status === 'different' || (!same && f.status === 'unknown'));
}

export async function selectionChanges(compared: Compared, first: Id, second: Id): Promise<SelectionChanges> {
  const asked = askedBy(first, second);
  const same = asked === 'same';
  const kept = keptPosts(compared, first, second);
  await setImmediate();
  const comments: SelectionChanges['comments'] = [commentsOf(first), commentsOf(second)];
  return {
    first: pick(first),
    second: pick(second),
    sameQuestion: same,
    asked,
    differs: differences(first, second, same),
    keptFirst: kept.keptFirst,
    keptSecond: kept.keptSecond,
    groups: same ? (Object.fromEntries(KEPT_GROUPS.map((g) => [g, kept.groups[g].length])) as Record<KeptGroup, number>) : null,
    comments,
  };
}
