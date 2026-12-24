// Two selections of one collection, side by side. Their posts are in postPages.ts.

import type { ComparedSelection, Comparison } from '../../shared/compare.js';
import type { PartState } from '../../shared/collections.js';
import { compareSnapshots } from '../../shared/snapshotCompare.js';
import type { Id } from '../../shared/types.js';
import { getDb, type Row } from '../sqlite.js';
import { brokeOff } from './parts.js';
import { postCounts, stageCounts } from './postPages.js';
import { madeBy } from './runs.js';
import { selectionSnapshot } from './selections.js';

/** The collection of a selection; null when there is no such selection. */
export function collectionOfSelection(id: Id): Id | null {
  const row = getDb().prepare('SELECT collection_id FROM selections WHERE id = ?').get(id) as Row | undefined;
  return (row?.collection_id as string) ?? null;
}

function side(id: Id): ComparedSelection {
  const row = getDb().prepare('SELECT name, status, created_at FROM selections WHERE id = ?').get(id) as Row;
  const run = getDb().prepare(`SELECT id, kind, status, collection_id, selection_id FROM runs WHERE ${madeBy('?')}`).get(id, id) as Row | undefined;
  const status = (row.status as PartState | null) ?? 'incomplete';
  return {
    id,
    name: (row.name as string | null) ?? null,
    status,
    brokeOff: status === 'incomplete' && brokeOff(id, run),
    stages: stageCounts(id),
    createdAt: row.created_at as string,
    runId: (run?.id as string) ?? null,
    snapshot: selectionSnapshot(id),
  };
}

/** Both selections must exist and be of `collectionId`. */
export function comparison(collectionId: Id, a: Id, b: Id): Comparison {
  const project = getDb()
    .prepare('SELECT c.project_id, p.name FROM collections c LEFT JOIN projects p ON p.id = c.project_id WHERE c.id = ?')
    .get(collectionId) as Row;
  const first = side(a);
  const second = side(b);
  return {
    projectId: project.project_id as string,
    projectName: (project.name as string) ?? '',
    collectionId,
    first,
    second,
    groups: postCounts({ compare: [a, b] }, {}).counts.groups!,
    fields: compareSnapshots(first.snapshot, second.snapshot),
  };
}
