// The requests of a stored analysis, built again from its snapshot and the stored posts.

import { analysisSnapshotJson, analysisView, evidenceOf, selectionOfAnalysis } from '../db/questions.js';
import { firstRequest } from '../reconciler/reconcile.js';
import { listPosts } from '../db/posts.js';
import { parseQuestionSnapshot } from '../snapshot.js';
import type { Id } from '../../shared/types.js';
import { readerPosts } from '../readers/split.js';
import { asking, reconcilerSettings, requestsFor } from './task.js';

export function rebuildRequests(analysisId: Id): ReturnType<typeof requestsFor> {
  const snapshot = parseQuestionSnapshot(analysisSnapshotJson(analysisId));
  return requestsFor(snapshot, readerPosts(listPosts(selectionOfAnalysis(analysisId), { stage: 'jev' })));
}

/** The reconciler's request. Where the findings need several, only the first: the others follow from answers. */
export function rebuildReconcilerRequest(analysisId: Id): ReturnType<typeof firstRequest> {
  const snapshot = parseQuestionSnapshot(analysisSnapshotJson(analysisId));
  const read = analysisView(analysisId)!.postsRead;
  return firstRequest(asking(snapshot), evidenceOf(analysisId), { read }, reconcilerSettings(snapshot));
}
