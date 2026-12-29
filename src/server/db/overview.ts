// The collections of a project, each with its selections and digests, and one of either in detail.

import { refreshOf } from './refreshLine.js';
import type { DigestLength } from '../../shared/digestLength.js';
import type {
  CollectionDetail,
  CollectionSummary,
  DigestRef,
  PartState,
  ProjectCollections,
  SelectionDetail,
  SelectionSummary,
} from '../../shared/collections.js';
import type { DigestMeta, Id, RunCost, RunStats } from '../../shared/types.js';
import { valueOf } from '../../shared/snapshotValue.js';
import { seedsOfCollection } from './seedsOfCollection.js';
import { jevWasOff } from '../../shared/verdicts.js';
import { viewOf } from './combinedView.js';
import { changesOf, combinationOf, fromFindingsOf, sourceSelectionId, type MadeFromIt } from '../../shared/madeFrom.js';
import { madeFromResult, resultExists } from './madeFrom.js';
import { compareSnapshots, type FieldComparison } from '../../shared/snapshotCompare.js';
import { reconstructed, type CollectionSnapshot, type SelectionSnapshot, type Value } from '../snapshot.js';
import { BLANKS, getDb, json, type Row } from '../sqlite.js';
import { collectionSnapshot, listChannels } from './collections.js';
import { brokeOff } from './parts.js';
import { madeBy } from './runs.js';
import { incompletePartsOf, madeFromCollection, mergedNames } from './merged.js';
import { mergedInfo } from './mergedInfo.js';
import { stageCounts } from './selectionPosts.js';
import { selectionSnapshot } from './selections.js';
import { tokensOf } from '../../shared/subscription.js';

const count = (sql: string, ...params: string[]): number => Number((getDb().prepare(sql).get(...params) as Row).n);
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

const listed = (madeFromIt: MadeFromIt[]) => (madeFromIt.length > 0 ? { madeFromIt } : {});

/** The digests of a project, or of one selection of it, newest first. */
function digestsOf(where: string, id: Id): StoredDigest[] {
  const rows = getDb()
    .prepare(
      `SELECT d.id, d.title, d.created_at, d.meta_json, a.selection_id, json_extract(a.snapshot, '$.length.recorded') AS length, c.project_id AS selection_project, r.stats_json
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
        // Only chat models are asked on the subscription, so the run's tokens are the writing's.
        ...tokensOf({ subscriptionTokens: costOf(r.stats_json).subscriptionTokens ?? meta.subscriptionTokens }),
        ...(r.length ? { length: r.length as DigestLength } : {}),
        ...listed(madeFromResult('digest', r.id as string)),
      },
    };
  });
}

/**
 * Jev's cost of making one selection. A run with a walk topic of its own made two, and keeps the
 * walk's share apart; the rest is that of the one made with the criteria.
 */
function jevCostOf(run: Row | undefined, selectionId: Id): number | null {
  const stats = json<Partial<RunStats>>(run?.stats_json, {});
  const total = known(stats.cost?.jevCostUsd);
  const asked = stats.walkTopic?.asked;
  if (!asked) return total;
  if (selectionId === stats.walkTopic!.selectionId) return asked.jevCostUsd;
  return total === null ? null : total - asked.jevCostUsd;
}

function selectionSummary(row: Row, digests: DigestRef[]): SelectionSummary {
  const id = row.id as string;
  const run = getDb().prepare(`SELECT id, kind, status, stats_json, collection_id, selection_id FROM runs WHERE ${madeBy('?')}`).get(id, id) as Row | undefined;
  const snapshot = selectionSnapshot(id);
  const found = fromFindingsOf(snapshot);
  const combination = combinationOf(snapshot);
  const changes = changesOf(snapshot);
  const gone = (collectionId: Id) => getDb().prepare('SELECT 1 FROM collections WHERE id = ?').get(collectionId) === undefined;
  return {
    id,
    name: (row.name as string | null) ?? null,
    ...(found ? { fromFindings: { ...found, deleted: !resultExists('analysis', found.analysisId) } } : {}),
    status: state(row.status),
    brokeOff: state(row.status) === 'incomplete' && brokeOff(id, run),
    ...(json<Partial<RunStats>>(run?.stats_json, {}).walkTopic?.selectionId === id ? { ofWalkTopic: true as const } : {}),
    createdAt: row.created_at as string,
    runId: (run?.id as string) ?? null,
    stages: stageCounts(id),
    ...(combination ? { combination: viewOf(combination) } : {}),
    ...(changes ? { fromChanges: { ...changes, deleted: { earlier: gone(changes.earlier.id), later: gone(changes.later.id) } } } : {}),
    // Choosing from findings, combining or comparing asked no model.
    costUsd: found || combination || changes ? 0 : jevCostOf(run, id),
    digests,
  };
}

function collectionSummary(row: Row, digestsBySelection: (selectionId: Id) => DigestRef[]): CollectionSummary {
  const id = row.id as string;
  // Jobs on a collection are runs too; the one that made it is its walk or merge. A combination that
  // had to merge made it as well (#160): one started before the collection was there.
  const run = getDb()
    .prepare(
      `SELECT id FROM runs WHERE collection_id = ?1 AND (kind IN ('walk', 'merge') OR (kind = 'combine' AND created_at <= ?2))
       ORDER BY kind = 'combine', created_at, rowid LIMIT 1`,
    )
    .get(id, row.created_at as string) as Row | undefined;
  const selections = getDb()
    .prepare('SELECT id, status, created_at, name FROM selections WHERE collection_id = ? ORDER BY created_at, id')
    .all(id) as Row[];
  const names = mergedNames(id);
  const refreshed = refreshOf('collection', id);
  const seeds = seedsOfCollection(id);
  return {
    id,
    ...(refreshed ? { refreshOf: refreshed.nearest ?? refreshed.id } : {}),
    name: (row.name as string | null) ?? null,
    ...(names ? { mergedOf: names } : {}),
    status: state(row.status),
    createdAt: row.created_at as string,
    runId: (run?.id as string) ?? null,
    posts: count('SELECT count(*) AS n FROM collection_posts WHERE collection_id = ?', id),
    channelCount: count('SELECT count(*) AS n FROM collection_channels WHERE collection_id = ?', id),
    window: collectionSnapshot(id)?.window ?? null,
    ...(seeds ? { seeds } : {}),
    selections: selections.map((s) => selectionSummary(s, digestsBySelection(s.id as string))),
  };
}

export function projectCollections(projectId: Id): ProjectCollections {
  const digests = digestsOf('d.project_id = ?', projectId);
  const ofThisProject = (d: StoredDigest) => d.selectionId !== null && d.selectionProjectId === projectId;
  const rows = getDb()
    .prepare('SELECT id, status, created_at, name FROM collections WHERE project_id = ? ORDER BY created_at DESC, id')
    .all(projectId) as Row[];
  return {
    collections: rows.map((row) =>
      collectionSummary(row, (selectionId) => digests.filter((d) => ofThisProject(d) && d.selectionId === selectionId).map((d) => d.ref)),
    ),
    digestsWithoutSelection: digests.filter((d) => !ofThisProject(d)).map((d) => d.ref),
  };
}

const FROM_FIRST_SELECTION = "the thresholds of the first selection, which up to 0.4.0 were also the walk's";

/**
 * A run up to 0.4.0 had one pair of thresholds and stored it with its selection only, so a
 * collection that doesn't name the walk's takes them from the walk's own selection, as
 * reconstructed. Once that one is deleted, another selection may have other ones: they are unknown.
 */
function withWalkThresholds(snapshot: CollectionSnapshot | null, selectionId: Id | undefined): CollectionSnapshot | null {
  const first = selectionId === undefined ? null : selectionSnapshot(selectionId);
  if (!snapshot || !first) return snapshot;
  const filled = (own: Value<number>, theirs: Value<number>): Value<number> => {
    if (own.origin !== 'unknown' || theirs.origin === 'unknown') return own;
    return reconstructed(theirs.origin === 'recorded' ? theirs.recorded : theirs.reconstructed, FROM_FIRST_SELECTION);
  };
  const { relevanceThreshold, minSignal } = snapshot.walkThresholds;
  return {
    ...snapshot,
    walkThresholds: {
      relevanceThreshold: filled(relevanceThreshold, first.thresholds.relevanceThreshold),
      minSignal: filled(minSignal, first.thresholds.minSignal),
    },
  };
}

/** The digests of a selection that belong to the project the selection is in. */
const digestsOfSelection = (selectionId: Id): DigestRef[] =>
  digestsOf('d.project_id = c.project_id AND a.selection_id = ?', selectionId).map((d) => d.ref);

const PROJECT_OF_COLLECTION = `SELECT c.id, c.status, c.created_at, c.name, c.project_id, p.name AS project_name
  FROM collections c LEFT JOIN projects p ON p.id = c.project_id WHERE c.id = ?`;

function judgedByJev({ id, stages }: SelectionSummary): number {
  return jevWasOff(selectionSnapshot(id)) ? 0 : stages.droppedByJev + stages.kept;
}

export function collectionDetail(id: Id): CollectionDetail | null {
  const row = getDb().prepare(PROJECT_OF_COLLECTION).get(id) as Row | undefined;
  if (!row) return null;
  const summary = collectionSummary(row, digestsOfSelection);
  const walk = summary.selections.find((s) => s.runId !== null && s.runId === summary.runId);
  const merged = mergedInfo(id);
  const mergedInto = madeFromCollection(id);
  return {
    ...summary,
    ...(merged ? { merged } : {}),
    ...(mergedInto.length ? { mergedInto } : {}),
    projectId: row.project_id as string,
    projectName: (row.project_name as string) ?? '',
    snapshot: withWalkThresholds(collectionSnapshot(id), walk?.id),
    counts: {
      read: summary.posts,
      withoutText: count("SELECT count(*) AS n FROM collection_posts WHERE collection_id = ? AND trim(text, ?) = ''", id, BLANKS),
      selectionId: walk?.id ?? null,
      droppedByPrefilter: walk?.stages.droppedByPrefilter ?? null,
      judged: walk ? judgedByJev(walk) : null,
    },
    channels: listChannels(id),
  };
}

export function selectionDetail(id: Id): SelectionDetail | null {
  const row = getDb().prepare('SELECT id, status, created_at, collection_id, name FROM selections WHERE id = ?').get(id) as Row | undefined;
  if (!row) return null;
  const collection = getDb().prepare(PROJECT_OF_COLLECTION).get(row.collection_id as string) as Row;
  return {
    ...selectionSummary(row, digestsOfSelection(id)),
    projectId: collection.project_id as string,
    projectName: (collection.project_name as string) ?? '',
    collection: {
      id: collection.id as string,
      name: (collection.name as string | null) ?? null,
      status: state(collection.status),
      createdAt: collection.created_at as string,
      window: collectionSnapshot(collection.id as string)?.window ?? null,
      ...(mergedNames(collection.id as string) ? { mergedOf: mergedNames(collection.id as string)! } : {}),
      ...(incompletePartsOf(collection.id as string).length ? { incompleteParts: incompletePartsOf(collection.id as string) } : {}),
    },
    snapshot: selectionSnapshot(id),
    madeFromDeleted: sourceWasDeleted(selectionSnapshot(id)),
    changed: changedFromSource(selectionSnapshot(id)),
    ...(startedElsewhere(selectionSnapshot(id), collection.id as string) ? { startedElsewhere: true as const } : {}),
  };
}

function changedFromSource(snapshot: SelectionSnapshot | null): FieldComparison[] {
  const from = sourceSelectionId(snapshot);
  if (from === null || !selectionExists(from)) return [];
  return compareSnapshots(selectionSnapshot(from), snapshot).filter((f) => f.status === 'different');
}

function sourceWasDeleted(snapshot: SelectionSnapshot | null): boolean {
  const from = sourceSelectionId(snapshot);
  return from !== null && !selectionExists(from);
}

/** Whether it started with the settings of a selection of another collection, as a merged one's first does (#159). */
function startedElsewhere(snapshot: SelectionSnapshot | null, collectionId: Id): boolean {
  const from = sourceSelectionId(snapshot);
  if (from === null) return false;
  const of = getDb().prepare('SELECT collection_id FROM selections WHERE id = ?').get(from) as { collection_id: Id } | undefined;
  return of !== undefined && of.collection_id !== collectionId;
}

export function collectionExists(id: Id): boolean {
  return getDb().prepare('SELECT 1 FROM collections WHERE id = ?').get(id) !== undefined;
}
export function selectionExists(id: Id): boolean {
  return getDb().prepare('SELECT 1 FROM selections WHERE id = ?').get(id) !== undefined;
}
