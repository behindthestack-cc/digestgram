// The requests of a stored analysis, built again from its snapshot and the stored posts.

import { analysisSnapshotJson, selectionOfAnalysis } from '../db/questions.js';
import { listPosts } from '../db/posts.js';
import { parseQuestionSnapshot } from '../snapshot.js';
import type { Id } from '../../shared/types.js';
import { readerPosts } from '../readers/split.js';
import { requestsFor } from './task.js';

export function rebuildRequests(analysisId: Id): ReturnType<typeof requestsFor> {
  const snapshot = parseQuestionSnapshot(analysisSnapshotJson(analysisId));
  return requestsFor(snapshot, readerPosts(listPosts(selectionOfAnalysis(analysisId), { stage: 'jev' })));
}
