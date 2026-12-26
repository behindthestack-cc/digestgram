// The choice of posts the form of a question offers after a result (#113).

import * as db from '../db.js';
import { analysisSnapshotJson, analysisView } from '../db/questions.js';
import { stageCounts } from '../db/selectionPosts.js';
import { parseQuestionSnapshot } from '../snapshot.js';
import { resolveOnly } from './only.js';
import type { OnlyRequest } from '../../shared/madeFrom.js';
import type { QuestionAfter } from '../../shared/questionForm.js';
import type { Id } from '../../shared/types.js';

/**
 * The posts the result of `?after=<kind>:<id>` cites, or else the same ones as the analysis the form
 * starts from was asked about. Null without either.
 */
export function afterOf(selectionId: Id, after: string | undefined, fromId: string | undefined): { ok: true; after: QuestionAfter } | { ok: false; error: string } | null {
  let request: OnlyRequest | null = null;
  if (after) {
    const [kind, id] = after.split(':');
    if ((kind !== 'analysis' && kind !== 'digest') || !id) return { ok: false, error: 'There is no such result.' };
    request = { kind, id };
  } else if (fromId && parseQuestionSnapshot(analysisSnapshotJson(fromId)).only) {
    request = { kind: 'repeat', id: fromId };
  }
  if (!request) return null;
  const resolved = resolveOnly(request, selectionId);
  if (!resolved.ok) return resolved;
  const all = stageCounts(selectionId).kept;
  const { madeFrom: from, posts } = resolved.only;
  const answered = from.kind === 'analysis' ? { answered: analysisView(from.id)?.answer != null } : {};
  return { ok: true, after: { only: request, kind: from.kind, name: from.name, posts: posts.length, all, ...answered } };
}
