// The requests of a stored analysis, built again from its snapshot and the stored posts.

import { analysisSnapshotJson, analysisView, evidenceOf, selectionOfAnalysis } from '../db/questions.js';
import { firstRequests, lastRequest, type Material, type Request } from '../reconciler/requests.js';
import { listPosts } from '../db/posts.js';
import { parseQuestionSnapshot } from '../snapshot.js';
import type { Id } from '../../shared/types.js';
import { readerPosts } from '../readers/split.js';
import { asking, reconcilerSettings, requestsFor } from './task.js';

export function rebuildRequests(analysisId: Id): ReturnType<typeof requestsFor> {
  const snapshot = parseQuestionSnapshot(analysisSnapshotJson(analysisId));
  return requestsFor(snapshot, readerPosts(listPosts(selectionOfAnalysis(analysisId), { stage: 'jev' })));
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
