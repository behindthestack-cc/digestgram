// Runs.

import type { PartState } from '../../shared/collections.js';
import type { Id, RunPhase, RunResult, RunStats, RunSummary } from '../../shared/types.js';
import type { CollectionSnapshot, SelectionSnapshot } from '../snapshot.js';
import { getDb, json, newId, nowIso, type Row } from '../sqlite.js';
import { noteReadEnded } from './collections.js';
import { allJudged, close, inTransaction, mustStillExist } from './parts.js';
import { createSelection } from './selections.js';
import { checkEnded } from './scopeChecks.js';

/**
 * The run's walk is done: its collection is finished, and so is its selection when all posts were
 * judged. A walk that ends in another way is not reported here; ending the run closes what is left.
 */
export function finishWalk(runId: Id): void {
  inTransaction(() => {
    noteReadEnded(collectionOfRun(runId));
    const selectionId = selectionOfRun(runId);
    close('selection', selectionId, allJudged(selectionId) ? 'finished' : 'incomplete');
    close('collection', collectionOfRun(runId), 'finished');
  });
}

/** What shapes the collection and the selection of a new run. */
export interface RunSnapshots {
  collection: CollectionSnapshot;
  selection: SelectionSnapshot;
}

/** The selection that holds a walk's own answers, of a run with a walk topic of its own; NULL for any other. */
export const WALK_SELECTION = "json_extract(stats_json, '$.walkTopic.selectionId')";

/**
 * The condition on a run for having made the selection with the id of the SQL expression `id`: the
 * one it points at, or the walk's where it has a walk topic of its own.
 */
export const madeBy = (id: string): string =>
  `kind NOT IN ('digest', 'question', 'trial', 'comments', 'scope_check', 'merge') AND (selection_id = ${id} OR ${WALK_SELECTION} = ${id})`;

/** The name of the selection that holds a walk's own answers, beside the one made with the criteria. */
export const WALK_SELECTION_NAME = 'Walk topic';

/**
 * A new run, with the collection its walk will write into and the selection of it that holds its
 * verdicts. With a walk topic of its own, that selection is the walk's, and the run makes a second
 * one with the criteria later (createCriteriaSelection).
 */
export function createRun(projectId: Id, stats: RunStats, snapshots?: RunSnapshots, ownWalkTopic = false): Id {
  const id = newId('run');
  const collectionId = newId('col');
  const ts = nowIso();
  inTransaction(() => {
    getDb()
      .prepare('INSERT INTO collections (id, project_id, status, snapshot, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(collectionId, projectId, 'being_made' satisfies PartState, snapshots ? JSON.stringify(snapshots.collection) : null, ts);
    const selectionId = createSelection(collectionId, snapshots?.selection, ownWalkTopic ? WALK_SELECTION_NAME : undefined);
    getDb()
      .prepare(
        `INSERT INTO runs (id, project_id, status, phase, stats_json, created_at, updated_at, collection_id, selection_id)
         VALUES (?, ?, 'running', 'queued', ?, ?, ?, ?, ?)`,
      )
      .run(id, projectId, JSON.stringify(ownWalkTopic ? { ...stats, walkTopic: { selectionId } } : stats), ts, ts, collectionId, selectionId);
  });
  return id;
}

/**
 * The second selection of a run with a walk topic of its own, made with the criteria once the walk
 * is done. From here on the run points at it, also when it stays incomplete, and names the walk's as
 * the one it is made from, so that neither can be deleted while the run goes on.
 */
export function createCriteriaSelection(runId: Id, snapshot: SelectionSnapshot): Id {
  return inTransaction(() => {
    const selectionId = createSelection(collectionOfRun(runId), snapshot);
    getDb()
      .prepare('UPDATE runs SET from_selection_id = selection_id, selection_id = ?, updated_at = ? WHERE id = ?')
      .run(selectionId, nowIso(), runId);
    return selectionId;
  });
}

/**
 * A new run that makes a selection of a collection which is there already. It makes no collection,
 * and names the one it reads.
 */
export function createSelectionRun(job: {
  projectId: Id;
  collectionId: Id;
  stats: RunStats;
  snapshot?: SelectionSnapshot;
  name: string;
  /** The name the app made, where `name` is the user's own. */
  madeName?: string;
  /** Null for the first selection of a merged collection that starts from no selection (#159). */
  fromSelectionId: Id | null;
}): { runId: Id; selectionId: Id } {
  const runId = newId('run');
  const ts = nowIso();
  return inTransaction(() => {
    if (job.fromSelectionId) mustStillExist('selection', job.fromSelectionId);
    const selectionId = createSelection(job.collectionId, job.snapshot, job.name, job.madeName);
    getDb()
      .prepare(
        `INSERT INTO runs (id, project_id, status, phase, stats_json, created_at, updated_at, collection_id, selection_id, kind, from_selection_id)
         VALUES (?, ?, 'running', 'queued', ?, ?, ?, ?, ?, 'selection', ?)`,
      )
      .run(runId, job.projectId, JSON.stringify(job.stats), ts, ts, job.collectionId, selectionId, job.fromSelectionId);
    return { runId, selectionId };
  });
}

/** A new run that writes a digest from a selection which is there already. */
export function createDigestRun(job: { projectId: Id; collectionId: Id; selectionId: Id; stats: RunStats }): Id {
  const runId = newId('run');
  const ts = nowIso();
  inTransaction(() => {
    mustStillExist('selection', job.selectionId);
    getDb()
      .prepare(
        `INSERT INTO runs (id, project_id, status, phase, stats_json, created_at, updated_at, collection_id, selection_id, kind)
         VALUES (?, ?, 'running', 'queued', ?, ?, ?, ?, ?, 'digest')`,
      )
      .run(runId, job.projectId, JSON.stringify(job.stats), ts, ts, job.collectionId, job.selectionId);
  });
  return runId;
}

/** The comment set a run made; '' when it made none. */
function commentSetOfRun(runId: Id): Id {
  const row = getDb().prepare('SELECT comment_set_id FROM runs WHERE id = ?').get(runId) as Row | undefined;
  return (row?.comment_set_id as string | null | undefined) ?? '';
}

/** The collection a run wrote into. A run that does not exist has none: '', which holds nothing. */
export function collectionOfRun(runId: Id): Id {
  const row = getDb().prepare('SELECT collection_id FROM runs WHERE id = ?').get(runId) as Row | undefined;
  return (row?.collection_id as string | undefined) ?? '';
}

/** The selection that holds a run's verdicts. A run that does not exist has none: '', which holds nothing. */
export function selectionOfRun(runId: Id): Id {
  const row = getDb().prepare('SELECT selection_id FROM runs WHERE id = ?').get(runId) as Row | undefined;
  return (row?.selection_id as string | undefined) ?? '';
}

function kindOfRun(runId: Id): RunSummary['kind'] | null {
  const row = getDb().prepare('SELECT kind FROM runs WHERE id = ?').get(runId) as Row | undefined;
  return (row?.kind as RunSummary['kind'] | undefined) ?? null;
}

/** The walk of a collection: its selection and the tokens Jev was charged for. Null when there is none. */
export function walkOfCollection(collectionId: Id): { selectionId: Id; inputTokens: number } | null {
  const row = getDb()
    .prepare("SELECT selection_id, stats_json FROM runs WHERE collection_id = ? AND kind = 'walk'")
    .get(collectionId) as Row | undefined;
  const stats = json<RunStats | null>(row?.stats_json, null);
  // With a walk topic of its own, the walk's selection and its share of the charges are kept apart.
  const own = stats?.walkTopic;
  const selectionId = own?.selectionId ?? (row?.selection_id as string | null | undefined);
  if (!selectionId) return null;
  return {
    selectionId,
    inputTokens: own?.asked?.jevInputTokens ?? stats?.cost?.jevInputTokens ?? 0,
  };
}

/** How long a request to Jev took in the newest job that asked; null when no job has asked yet. */
export function secondsPerJevRequest(concurrency: number): number | null {
  const rows = getDb()
    .prepare("SELECT stats_json FROM runs WHERE kind = 'selection' AND status = 'done' ORDER BY created_at DESC LIMIT 20")
    .all() as Row[];
  for (const row of rows) {
    const stats = json<RunStats | null>(row.stats_json, null);
    if (stats?.cost.jevCalls && stats.durationMs) return stats.durationMs / 1000 / Math.ceil(stats.cost.jevCalls / concurrency);
  }
  return null;
}

/** The runs that are stored as running, oldest first. */
export function runningRunIds(): Id[] {
  const rows = getDb().prepare("SELECT id FROM runs WHERE status = 'running' ORDER BY created_at, id").all() as Row[];
  return rows.map((r) => r.id as string);
}

export function updateRun(
  id: Id,
  patch: { status?: RunSummary['status']; phase?: RunPhase; stats?: RunStats; error?: string | null; digestId?: Id | null },
): void {
  const sets: string[] = ['updated_at = ?'];
  const params: (string | null)[] = [nowIso()];
  if (patch.status) {
    sets.push('status = ?');
    params.push(patch.status);
  }
  if (patch.phase) {
    sets.push('phase = ?');
    params.push(patch.phase);
  }
  if (patch.stats) {
    sets.push('stats_json = ?');
    params.push(JSON.stringify(patch.stats));
  }
  if (patch.error !== undefined) {
    sets.push('error = ?');
    params.push(patch.error);
  }
  if (patch.digestId !== undefined) {
    sets.push('digest_id = ?');
    params.push(patch.digestId);
  }
  params.push(id);
  inTransaction(() => {
    getDb().prepare(`UPDATE runs SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    // A run that has ended writes no more: what it was still making stays as far as it got.
    if (patch.status && patch.status !== 'running') {
      // Only a walk makes a collection; another job reads one.
      if (kindOfRun(id) === 'walk') close('collection', collectionOfRun(id), 'incomplete');
      close('selection', selectionOfRun(id), 'incomplete');
      close('comment_set', commentSetOfRun(id), 'incomplete');
      checkEnded(id, patch.status);
    }
  });
}

/** A run with its project's name, and whether the digest and the walk's own selection it names are still there. */
const RUNS = `SELECT r.*, p.name AS project_name, EXISTS (SELECT 1 FROM digests g WHERE g.id = r.digest_id) AS digest_there,
    EXISTS (SELECT 1 FROM selections s WHERE s.id = ${WALK_SELECTION}) AS walk_selection_there
  FROM runs r LEFT JOIN projects p ON p.id = r.project_id`;

/**
 * Every run gets a collection and a selection when it is started, so a missing one was deleted. A
 * digest's id stays with the run, so it was deleted when no digest has it any more.
 */
function deletedOf(row: Row, { walkTopic }: RunStats): RunResult[] {
  // A merge makes no selection, and names its collection only once it has made it.
  if (row.kind === 'merge') return row.status === 'done' && !row.collection_id ? ['collection'] : [];
  // A combination has a selection only once it is done, and its collection once that is known.
  if (row.kind === 'combine') return row.status !== 'done' ? [] : [...(row.collection_id ? [] : (['collection'] as const)), ...(row.selection_id ? [] : (['selection'] as const))];
  return [
    ...(row.collection_id ? [] : (['collection'] as const)),
    ...(row.selection_id ? [] : (['selection'] as const)),
    // Until the criteria are asked, the walk's selection is the one the run points at.
    ...(walkTopic?.asked && !row.walk_selection_there ? (['walk_selection'] as const) : []),
    ...(row.digest_id && !row.digest_there ? (['digest'] as const) : []),
    // A comment set or a question's analysis deleted on its own: with its selection, the selection says it already.
    ...(row.kind === 'comments' && row.selection_id && !row.comment_set_id ? (['comment_set'] as const) : []),
    ...(row.kind === 'question' && row.selection_id && !row.analysis_id ? (['analysis'] as const) : []),
  ];
}

function rowToRunSummary(row: Row): RunSummary {
  const stats = json<RunStats>(row.stats_json, emptyStats());
  return {
    id: row.id as string,
    projectId: row.project_id as string,
    projectName: (row.project_name as string) ?? '',
    status: row.status as RunSummary['status'],
    phase: row.phase as RunPhase,
    stats,
    error: (row.error as string) ?? null,
    digestId: (row.digest_id as string) ?? null,
    createdAt: row.created_at as string,
    kind: row.kind as RunSummary['kind'],
    collectionId: (row.collection_id as string) ?? null,
    selectionId: (row.selection_id as string) ?? null,
    analysisId: (row.analysis_id as string) ?? null,
    deleted: deletedOf(row, stats),
    // Only a fetch of comments has it, so no other answer gains a field.
    ...(row.comment_set_id ? { commentSetId: row.comment_set_id as string } : {}),
  };
}

export function getRun(id: Id): RunSummary | null {
  const row = getDb()
    .prepare(`${RUNS} WHERE r.id = ?`)
    .get(id) as Row | undefined;
  return row ? rowToRunSummary(row) : null;
}

export function listRuns(projectId?: Id): RunSummary[] {
  const rows = (
    projectId
      ? getDb()
          .prepare(`${RUNS} WHERE r.project_id = ? ORDER BY r.created_at DESC`)
          .all(projectId)
      : getDb()
          .prepare(`${RUNS} ORDER BY r.created_at DESC LIMIT 100`)
          .all()
  ) as Row[];
  return rows.map(rowToRunSummary);
}

/** The last 100 walks of all projects, newest first, however many other jobs ran since. */
export function listWalks(): RunSummary[] {
  const rows = getDb()
    .prepare(`${RUNS} WHERE r.kind = 'walk' ORDER BY r.created_at DESC LIMIT 100`)
    .all() as Row[];
  return rows.map(rowToRunSummary);
}

export function emptyStats(): RunStats {
  return {
    funnel: {
      channelsDiscovered: 0,
      channelsFetched: 0,
      channelsExpanded: 0,
      channelsGatedOut: 0,
      postsFetched: 0,
      postsAfterPrefilter: 0,
      postsAfterJev: 0,
      postsAfterLlm: 0,
      postsInDigest: 0,
    },
    cost: {
      jevCalls: 0,
      jevInputTokens: 0,
      jevCostUsd: 0,
      chatCalls: 0,
      chatInputTokens: 0,
      chatOutputTokens: 0,
      chatCostUsd: 0,
      totalUsd: 0,
    },
    depthReached: 0,
    startedAt: nowIso(),
    finishedAt: null,
    durationMs: null,
    llmFilterUsed: false,
    models: { planner: '', filter: '', writer: '', jev: '' },
  };
}

/** When the run that read a collection ended; null when it has no time. */
export function walkFinishedAt(collectionId: Id): string | null {
  const row = getDb()
    .prepare("SELECT stats_json FROM runs WHERE collection_id = ? AND kind = 'walk'")
    .get(collectionId) as Row | undefined;
  return json<{ finishedAt?: string | null }>(row?.stats_json, {}).finishedAt ?? null;
}
