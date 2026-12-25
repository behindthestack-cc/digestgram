// A selection as a side of a combination (#160): what it is, what it was made by, and its names.

import { getDb } from '../db.js';
import { mergedNames, partsOf } from '../db/merged.js';
import { calledBy } from '../combine/overview.js';
import { collectionRow } from '../combine/read.js';
import { selectionSnapshot } from '../db/selections.js';
import { madeBy } from '../db/runs.js';
import type { SelectionSnapshot, Value } from '../snapshot.js';
import { unknown } from '../snapshot.js';
import { changesOf, combinationOf, fromFindingsOf } from '../../shared/madeFrom.js';
import type { SideMadeBy } from '../../shared/combine.js';
import { selectionName } from '../../shared/snapshotWords.js';
import type { PartState } from '../../shared/collections.js';
import { shortCombination } from '../../shared/shortNames.js';
import type { Id } from '../../shared/types.js';

export interface SideRow {
  id: Id;
  projectId: Id;
  collectionId: Id;
  status: PartState;
  /** The name the pages show it by. */
  name: string;
  /** The user's or the app's own name of it; null for one that has none. */
  givenName: string | null;
  /** That name is the app's. */
  namedByApp: boolean;
  snapshot: SelectionSnapshot | null;
}

export function sideRow(id: Id): SideRow | null {
  const r = getDb()
    .prepare(
      `SELECT s.id, s.name, s.made_name, s.status, s.collection_id, c.project_id,
         (SELECT r.id FROM runs r WHERE ${madeBy('s.id')}) AS run_id
       FROM selections s JOIN collections c ON c.id = s.collection_id WHERE s.id = ?`,
    )
    .get(id) as Record<string, unknown> | undefined;
  if (!r) return null;
  const given = (r.name as string | null) ?? null;
  return {
    id,
    projectId: r.project_id as string,
    collectionId: r.collection_id as string,
    status: (r.status as PartState | null) ?? 'incomplete',
    name: selectionName({ name: given, runId: (r.run_id as string | null) ?? null }),
    givenName: given,
    namedByApp: given === r.made_name,
    snapshot: selectionSnapshot(id),
  };
}

/** The name a collection goes by; its date where it has none. */
export function collectionCalled(id: Id): string {
  const row = collectionRow(id)!;
  return calledBy(row) || `of ${row.createdAt.slice(0, 10)}`;
}

/** What a short name is made of: the selection's own name, or what its collection goes by. The app's name of a combination is too long to be cut. */
export function shortNameBase(side: SideRow): string {
  const combination = side.namedByApp ? combinationOf(side.snapshot) : null;
  return combination ? shortCombination(combination) : (side.givenName ?? collectionCalled(side.collectionId));
}

/** Whether one collection holds the other as a part, at whatever depth. */
export const holds = (collectionId: Id, part: Id): boolean => mergedNames(collectionId) !== null && partsOf(collectionId).some((p) => p.sourceId === part);

export function madeByOf(snapshot: SelectionSnapshot | null): SideMadeBy {
  const combination = combinationOf(snapshot);
  if (combination) return { kind: 'combined', combination };
  const from = fromFindingsOf(snapshot);
  if (from) return { kind: 'findings', from };
  const changes = changesOf(snapshot);
  if (changes) return { kind: 'changes', from: changes };
  const v = <T>(x: Value<T> | undefined): Value<T> => x ?? unknown;
  return {
    kind: 'criteria',
    topicStatement: v(snapshot?.criteria.topicStatement),
    coverage: v(snapshot?.criteria.coverage),
    filterRules: v(snapshot?.criteria.filterRules),
    relevanceThreshold: v(snapshot?.thresholds.relevanceThreshold),
    minSignal: v(snapshot?.thresholds.minSignal),
    jevEnabled: v(snapshot?.jev.enabled),
    jevModel: v(snapshot?.jev.model),
  };
}
