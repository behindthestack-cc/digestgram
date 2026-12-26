// The requests of a stored analysis, built again from its snapshot and the stored posts.

import { analysisSnapshotJson, analysisView, evidenceOf, selectionOfAnalysis, storedParts } from '../db/questions.js';
import { firstRequests, lastRequest, type Material, type Request } from '../reconciler/requests.js';
import { listPosts } from '../db/selectionPosts.js';
import { parseQuestionSnapshot } from '../snapshot.js';
import type { Id } from '../../shared/types.js';
import { postsAsked } from './posts.js';
import { originMaterial } from './origins.js';
import { readerRequest } from '../readers/read.js';
import { asking, questionParts, questionTask, reconcilerSettings } from './task.js';

/** One request per part, and one per piece where a part was read in pieces (#109). */
export function rebuildRequests(analysisId: Id): ReturnType<typeof readerRequest>[] {
  const snapshot = parseQuestionSnapshot(analysisSnapshotJson(analysisId));
  const task = questionTask(snapshot);
  const parts = questionParts(snapshot, postsAsked(snapshot, selectionOfAnalysis(analysisId), analysisId));
  return storedParts(analysisId).flatMap((stored, i) => stored.pieces.map((p) => readerRequest(task, parts[i]!.slice(p.from, p.to))));
}

/**
 * The reconciler's requests as they were sent the first time, but for those that put groups together and
 * that check them: they were made from groups that aren't stored. The days that code marks now were still
 * in those of an answer without `daysChecked`.
 */
export function rebuildReconcilerRequests(analysisId: Id): Request[] {
  const snapshot = parseQuestionSnapshot(analysisSnapshotJson(analysisId));
  const { postsRead: read, answer, comments } = analysisView(analysisId)!;
  const from: Material = { asking: asking(snapshot), findings: evidenceOf(analysisId), read, settings: reconcilerSettings(snapshot), ...(comments ? { comments } : {}), origins: originMaterial(analysisId, snapshot) };
  if (from.findings.length === 0) return [];
  const first = firstRequests(from);
  const grouping = [...first.groups, ...first.names].map((run) => run.request);
  return answer ? [...grouping, lastRequest(from, answer.groups, answer.names).request] : grouping;
}
