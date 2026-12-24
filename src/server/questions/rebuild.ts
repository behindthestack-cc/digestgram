// The requests of a stored analysis, built again from its snapshot and the stored posts.

import { analysisSnapshotJson, analysisView, evidenceOf, selectionOfAnalysis, storedParts } from '../db/questions.js';
import { firstRequests, lastRequest, type Material, type Request } from '../reconciler/requests.js';
import { listPosts } from '../db/posts.js';
import { parseQuestionSnapshot } from '../snapshot.js';
import type { Id } from '../../shared/types.js';
import { readerPosts } from '../readers/split.js';
import { readerRequest } from '../readers/read.js';
import { asking, questionParts, questionTask, reconcilerSettings } from './task.js';

/** One request per part, and one per piece where a part was read in pieces (#109). */
export function rebuildRequests(analysisId: Id): ReturnType<typeof readerRequest>[] {
  const snapshot = parseQuestionSnapshot(analysisSnapshotJson(analysisId));
  const task = questionTask(snapshot);
  const parts = questionParts(snapshot, readerPosts(listPosts(selectionOfAnalysis(analysisId), { stage: 'jev' })));
  return storedParts(analysisId).flatMap((stored, i) => stored.pieces.map((p) => readerRequest(task, parts[i]!.slice(p.from, p.to))));
}

/**
 * The reconciler's requests as they were sent the first time. Where the findings needed several, the
 * ones that put groups together are missing: they were made from groups that aren't stored.
 */
export function rebuildReconcilerRequests(analysisId: Id): Request[] {
  const snapshot = parseQuestionSnapshot(analysisSnapshotJson(analysisId));
  const { postsRead: read, answer } = analysisView(analysisId)!;
  const from: Material = { asking: asking(snapshot), findings: evidenceOf(analysisId), read, settings: reconcilerSettings(snapshot) };
  if (from.findings.length === 0) return [];
  const first = firstRequests(from);
  if ('whole' in first) return [first.whole];
  const grouping = [...first.groups, ...first.names].map((run) => run.request);
  return answer ? [...grouping, lastRequest(from, answer.groups, answer.names).request] : grouping;
}
