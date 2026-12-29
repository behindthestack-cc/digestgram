// Writing the answer again: a new analysis of the same selection over the findings of an earlier one,
// which asks no reader (#108).

import * as db from '../db.js';
import { createRewriteRun } from '../db/findings.js';
import { evidenceOf } from './view.js';
import { cannotCount, storedAnalysis } from '../db/questions.js';
import { runJob } from '../runs.js';
import { refusedStart } from '../models/usageStop.js';
import { openRouterKey } from '../secrets.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id } from '../../shared/types.js';
import { answerCost, pricesOf } from './estimate.js';
import { originMaterial } from './origins.js';
import { cannotTellOrigins } from './posts.js';
import { BUSY, NO_KEY, toWriteWith, write } from './job.js';

/** What writing the answer again costs, by the reconciler's requests for the findings that are sent. */
export async function rewriteCost(
  madeFromId: Id,
): Promise<{ ok: true; costUsd: number | null; costHighUsd: number | null } | { ok: false }> {
  const view = storedAnalysis(madeFromId);
  if (!view || !db.getProject(view.projectId)) return { ok: false };
  // The price is reckoned with the numbers the request would have.
  if (cannotTellOrigins(madeFromId)) return { ok: true, costUsd: null, costHighUsd: null };
  const { snapshot } = toWriteWith(madeFromId);
  const { reconciler } = await pricesOf({ reconciler: valueOf(snapshot.models.reconciler) });
  const { low, high } = answerCost(snapshot, evidenceOf(madeFromId), view.postsRead, reconciler, originMaterial(madeFromId, snapshot));
  return { ok: true, costUsd: low, costHighUsd: high };
}

export type StartRewriteResult = { ok: true; runId: Id; analysisId: Id } | { ok: false; error: string; status: number };

export function startRewriteJob(madeFromId: Id): StartRewriteResult {
  const refuse = (error: string, status = 400): StartRewriteResult => ({ ok: false, error, status });
  const view = storedAnalysis(madeFromId);
  if (!view) return refuse('Analysis not found.', 404);
  if (view.status === 'running') return refuse(BUSY, 409);
  if (!view.answer) return refuse('It has no answer yet. Write the answer first.', 409);
  const gone = cannotCount(madeFromId) ?? cannotTellOrigins(madeFromId);
  if (gone) return refuse(gone);
  const project = db.getProject(view.projectId);
  if (!project) return refuse('Project not found.', 404);
  if (evidenceOf(madeFromId).length > 0 && !openRouterKey()) return refuse(NO_KEY);

  const { snapshot, stats } = toWriteWith(madeFromId);
  const held = evidenceOf(madeFromId).length > 0 ? refusedStart(valueOf(snapshot.models.reconciler)) : null;
  if (held) return refuse(held);
  // Counted of the original: the copy of a finished one isn't finished yet, so parts that no longer fit would leave it unknown.
  const origins = originMaterial(madeFromId, snapshot);
  const { runId, analysisId } = createRewriteRun({
    madeFromId,
    projectId: view.projectId,
    collectionId: view.collectionId,
    selectionId: view.selectionId,
    stats,
    snapshot,
    missing: view.reading?.error ?? (view.reading?.status === 'cancelled' ? 'The question was cancelled before their turn came.' : null),
  });
  runJob(runId, (ledger) => write(ledger, analysisId, origins));
  return { ok: true, runId, analysisId };
}
