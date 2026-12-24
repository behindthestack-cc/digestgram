// Writing the answer again: a new analysis of the same selection over the findings of an earlier one,
// which asks no reader (#108).

import * as db from '../db.js';
import { createRewriteRun } from '../db/findings.js';
import { analysisView, evidenceOf } from '../db/questions.js';
import { runJob } from '../pipeline/runJob.js';
import { openRouterKey } from '../secrets.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id } from '../../shared/types.js';
import { answerCost, pricesOf } from './estimate.js';
import { toWriteWith, write } from './job.js';

/** What writing the answer again costs, by the reconciler's requests for the findings that are sent. */
export async function rewriteCost(originId: Id): Promise<{ ok: true; costUsd: number | null } | { ok: false }> {
  const view = analysisView(originId);
  const project = view && db.getProject(view.projectId);
  if (!view || !project) return { ok: false };
  const { snapshot } = toWriteWith(originId, project);
  const { reconciler } = await pricesOf({ reconciler: valueOf(snapshot.models.reconciler) });
  return { ok: true, costUsd: answerCost(snapshot, evidenceOf(originId), view.postsRead, reconciler) };
}

export type StartRewriteResult = { ok: true; runId: Id; analysisId: Id } | { ok: false; error: string; status: number };

export function startRewriteJob(originId: Id): StartRewriteResult {
  const refuse = (error: string, status = 400): StartRewriteResult => ({ ok: false, error, status });
  const view = analysisView(originId);
  if (!view) return refuse('Analysis not found.', 404);
  if (view.status === 'running') return refuse('This question is being worked on right now.', 409);
  if (!view.answer) return refuse('It has no answer yet. Write the answer first.', 409);
  const project = db.getProject(view.projectId);
  if (!project) return refuse('Project not found.', 404);
  if (evidenceOf(originId).length > 0 && !openRouterKey()) return refuse('No OpenRouter key is set, so no model can be asked. Add one on the Setup page.');

  const { snapshot, stats } = toWriteWith(originId, project);
  const { runId, analysisId } = createRewriteRun({
    originId,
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
