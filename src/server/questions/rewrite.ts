// Writing the answer again: a new analysis of the same selection over the findings of an earlier one,
// which asks no reader (#108).

import * as db from '../db.js';
import { createRewriteRun } from '../db/findings.js';
import { analysisView, cannotCount, evidenceOf } from '../db/questions.js';
import { runJob } from '../pipeline/runJob.js';
import { openRouterKey } from '../secrets.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id } from '../../shared/types.js';
import { answerCost, pricesOf } from './estimate.js';
import { toWriteWith, write } from './job.js';

/** What writing the answer again costs, by the reconciler's requests for the findings that are sent. */
export async function rewriteCost(
  madeFromId: Id,
): Promise<{ ok: true; costUsd: number | null; costHighUsd: number | null } | { ok: false }> {
  const view = analysisView(madeFromId);
  if (!view || !db.getProject(view.projectId)) return { ok: false };
  const { snapshot } = toWriteWith(madeFromId);
  const { reconciler } = await pricesOf({ reconciler: valueOf(snapshot.models.reconciler) });
  const { low, high } = answerCost(snapshot, evidenceOf(madeFromId), view.postsRead, reconciler);
  return { ok: true, costUsd: low, costHighUsd: high };
}

export type StartRewriteResult = { ok: true; runId: Id; analysisId: Id } | { ok: false; error: string; status: number };

export function startRewriteJob(madeFromId: Id): StartRewriteResult {
  const refuse = (error: string, status = 400): StartRewriteResult => ({ ok: false, error, status });
  const view = analysisView(madeFromId);
  if (!view) return refuse('Analysis not found.', 404);
  if (view.status === 'running') return refuse('This question is being worked on right now.', 409);
  if (!view.answer) return refuse('It has no answer yet. Write the answer first.', 409);
  const gone = cannotCount(madeFromId);
  if (gone) return refuse(gone);
  const project = db.getProject(view.projectId);
  if (!project) return refuse('Project not found.', 404);
  if (evidenceOf(madeFromId).length > 0 && !openRouterKey()) return refuse('No OpenRouter key is set, so no model can be asked. Add one on the Setup page.');

  const { snapshot, stats } = toWriteWith(madeFromId);
  const { runId, analysisId } = createRewriteRun({
    madeFromId,
    projectId: view.projectId,
    collectionId: view.collectionId,
    selectionId: view.selectionId,
    stats,
    snapshot,
    missing: view.reading?.error ?? (view.reading?.status === 'cancelled' ? 'The question was cancelled before their turn came.' : null),
  });
  runJob(runId, (ledger) => write(ledger, analysisId));
  return { ok: true, runId, analysisId };
}
