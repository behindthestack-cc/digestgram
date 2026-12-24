// The collections of a project, each with its selections and digests, and one of either in detail.

import type {
  CollectionDetail,
  CollectionSummary,
  DigestRef,
  PartState,
  ProjectCollections,
  SelectionDetail,
  SelectionSummary,
} from '../../shared/collections.js';
import type { DigestMeta, Id, RunCost } from '../../shared/types.js';
import { getDb, json, type Row } from '../sqlite.js';
import { collectionSnapshot, listChannels } from './collections.js';
import { postCounts } from './postPages.js';
import { selectionSnapshot } from './selections.js';

const count = (sql: string, id: Id): number => Number((getDb().prepare(sql).get(id) as Row).n);
const state = (status: unknown): PartState => (status as PartState | null) ?? 'incomplete';

/** The run's cost, as far as it stored one. */
function costOf(statsJson: unknown): Partial<RunCost> {
  return json<{ cost?: Partial<RunCost> }>(statsJson, {}).cost ?? {};
}
const known = (n: unknown): number | null => (typeof n === 'number' && Number.isFinite(n) ? n : null);

interface StoredDigest {
  /** The selection it is of; null when its analysis says nothing. */
  selectionId: Id | null;
  /** The project of that selection. */
  selectionProjectId: Id | null;
  ref: DigestRef;
}

/** The digests of a project, or of one selection of it, newest first. */
function digestsOf(where: string, id: Id): StoredDigest[] {
  const rows = getDb()
    .prepare(
      `SELECT d.id, d.title, d.created_at, d.meta_json, a.selection_id, c.project_id AS selection_project, r.stats_json
       FROM digests d
       LEFT JOIN analyses a ON a.id = d.analysis_id
       LEFT JOIN selections s ON s.id = a.selection_id
       LEFT JOIN collections c ON c.id = s.collection_id
       LEFT JOIN runs r ON r.analysis_id = d.analysis_id
       WHERE ${where} ORDER BY d.created_at DESC, d.id`,
    )
    .all(id) as Row[];
  return rows.map((r) => {
    const meta = json<Partial<DigestMeta>>(r.meta_json, {});
    return {
      selectionId: (r.selection_id as string) ?? null,
      selectionProjectId: (r.selection_project as string) ?? null,
      ref: {
        id: r.id as string,
        title: r.title as string,
        createdAt: r.created_at as string,
        posts: known(meta.postsInDigest),
        costUsd: known(costOf(r.stats_json).chatCostUsd),
        runCostUsd: known(meta.costUsd),
      },
    };
  });
}

function selectionSummary(row: Row, digests: DigestRef[]): SelectionSummary {
  const id = row.id as string;
  const run = getDb().prepare('SELECT id, stats_json FROM runs WHERE selection_id = ?').get(id) as Row | undefined;
  return {
    id,
    status: state(row.status),
    createdAt: row.created_at as string,
    runId: (run?.id as string) ?? null,
    stages: postCounts({ selectionId: id }, {}).counts.stages!,
    costUsd: known(costOf(run?.stats_json).jevCostUsd),
    digests,
  };
}

function collectionSummary(row: Row, digestsBySelection: (selectionId: Id) => DigestRef[]): CollectionSummary {
  const id = row.id as string;
  const run = getDb().prepare('SELECT id FROM runs WHERE collection_id = ?').get(id) as Row | undefined;
  const selections = getDb()
    .prepare('SELECT id, status, created_at FROM selections WHERE collection_id = ? ORDER BY created_at, id')
    .all(id) as Row[];
  return {
    id,
    status: state(row.status),
    createdAt: row.created_at as string,
    runId: (run?.id as string) ?? null,
    posts: count('SELECT count(*) AS n FROM collection_posts WHERE collection_id = ?', id),
    channelCount: count('SELECT count(*) AS n FROM collection_channels WHERE collection_id = ?', id),
    window: collectionSnapshot(id)?.window ?? null,
    selections: selections.map((s) => selectionSummary(s, digestsBySelection(s.id as string))),
  };
}

export function projectCollections(projectId: Id): ProjectCollections {
  const digests = digestsOf('d.project_id = ?', projectId);
  const ofThisProject = (d: StoredDigest) => d.selectionId !== null && d.selectionProjectId === projectId;
  const rows = getDb()
    .prepare('SELECT id, status, created_at FROM collections WHERE project_id = ? ORDER BY created_at DESC, id')
    .all(projectId) as Row[];
  return {
    collections: rows.map((row) =>
      collectionSummary(row, (selectionId) => digests.filter((d) => ofThisProject(d) && d.selectionId === selectionId).map((d) => d.ref)),
    ),
    digestsWithoutSelection: digests.filter((d) => !ofThisProject(d)).map((d) => d.ref),
  };
}

/** The digests of a selection that belong to the project the selection is in. */
const digestsOfSelection = (selectionId: Id): DigestRef[] =>
  digestsOf('d.project_id = c.project_id AND a.selection_id = ?', selectionId).map((d) => d.ref);

const PROJECT_OF_COLLECTION = `SELECT c.id, c.status, c.created_at, c.project_id, p.name AS project_name
  FROM collections c LEFT JOIN projects p ON p.id = c.project_id WHERE c.id = ?`;

export function collectionDetail(id: Id): CollectionDetail | null {
  const row = getDb().prepare(PROJECT_OF_COLLECTION).get(id) as Row | undefined;
  if (!row) return null;
  const summary = collectionSummary(row, digestsOfSelection);
  const walk = summary.selections.find((s) => s.runId !== null && s.runId === summary.runId) ?? summary.selections[0];
  return {
    ...summary,
    projectId: row.project_id as string,
    projectName: (row.project_name as string) ?? '',
    snapshot: collectionSnapshot(id),
    counts: {
      read: summary.posts,
      withoutText: count("SELECT count(*) AS n FROM collection_posts WHERE collection_id = ? AND trim(text) = ''", id),
      selectionId: walk?.id ?? null,
      droppedByPrefilter: walk?.stages.droppedByPrefilter ?? null,
      judged: walk ? walk.stages.droppedByJev + walk.stages.kept : null,
    },
    channels: listChannels(id),
  };
}

export function selectionDetail(id: Id): SelectionDetail | null {
  const row = getDb().prepare('SELECT id, status, created_at, collection_id FROM selections WHERE id = ?').get(id) as Row | undefined;
  if (!row) return null;
  const collection = getDb().prepare(PROJECT_OF_COLLECTION).get(row.collection_id as string) as Row;
  return {
    ...selectionSummary(row, digestsOfSelection(id)),
    projectId: collection.project_id as string,
    projectName: (collection.project_name as string) ?? '',
    collection: {
      id: collection.id as string,
      status: state(collection.status),
      createdAt: collection.created_at as string,
      window: collectionSnapshot(collection.id as string)?.window ?? null,
    },
    snapshot: selectionSnapshot(id),
  };
}

export function collectionExists(id: Id): boolean {
  return getDb().prepare('SELECT 1 FROM collections WHERE id = ?').get(id) !== undefined;
}
export function selectionExists(id: Id): boolean {
  return getDb().prepare('SELECT 1 FROM selections WHERE id = ?').get(id) !== undefined;
}
