// From a request's `only` to the posts and their origin that the snapshot holds (#113).

import { citedBy } from '../db/cited.js';
import { parseQuestionSnapshot } from '../snapshot.js';
import { getDb, type Row } from '../sqlite.js';
import type { OnlyPosts, OnlyRequest } from '../../shared/origins.js';
import type { Id } from '../../shared/types.js';

export type ResolvedOnly = { ok: true; only: OnlyPosts } | { ok: false; error: string };

export function resolveOnly(request: OnlyRequest, selectionId: Id): ResolvedOnly {
  if (request.kind === 'repeat') {
    const row = getDb()
      .prepare("SELECT snapshot FROM analyses WHERE id = ? AND selection_id = ? AND kind = 'question'")
      .get(request.id, selectionId) as Row | undefined;
    const only = row && parseQuestionSnapshot(row.snapshot as string).only;
    return only ? { ok: true, only } : { ok: false, error: 'That analysis of this selection, asked on cited posts, doesn’t exist any more.' };
  }
  const cited = citedBy(request.kind, request.id, selectionId);
  if (!cited) return { ok: false, error: `That ${request.kind === 'digest' ? 'digest' : 'analysis'} doesn’t exist any more, or isn’t of this selection.` };
  return { ok: true, only: { madeFrom: { kind: request.kind, id: request.id, name: cited.name }, posts: cited.posts } };
}
