// From a request's `only` to what the snapshot holds (#113): the posts, and the result that cites them.

import { citedBy } from '../db/cited.js';
import { analysisSnapshotJson, storedAnalysis } from '../db/questions.js';
import { parseQuestionSnapshot } from '../snapshot.js';
import type { OnlyPosts, OnlyRequest } from '../../shared/madeFrom.js';
import type { Id } from '../../shared/types.js';

export type ResolvedOnly = { ok: true; only: OnlyPosts } | { ok: false; error: string };

export function resolveOnly(request: OnlyRequest, selectionId: Id): ResolvedOnly {
  if (request.kind === 'repeat') {
    const ofSelection = storedAnalysis(request.id)?.selectionId === selectionId;
    const only = ofSelection ? parseQuestionSnapshot(analysisSnapshotJson(request.id)).only : undefined;
    return only ? { ok: true, only } : { ok: false, error: 'That analysis of this selection, asked on cited posts, doesn’t exist any more.' };
  }
  const cited = citedBy(request.kind, request.id, selectionId);
  if (!cited) return { ok: false, error: `That ${request.kind === 'digest' ? 'digest' : 'analysis'} doesn’t exist any more, or isn’t of this selection.` };
  return { ok: true, only: { madeFrom: { kind: request.kind, id: request.id, name: cited.name }, posts: cited.posts } };
}
