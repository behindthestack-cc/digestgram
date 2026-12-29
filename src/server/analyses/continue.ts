// Going on with a digest that was stopped while it was read or written (#181): a new run and analysis
// that takes over what the readers said, with the first models and settings.

import * as db from '../db.js';
import { analysisSnapshot } from '../db/analyses.js';
import { mustStillExist } from '../db/parts.js';
import { refusedStart } from '../models/usageStop.js';
import { refreshOfRun } from '../db/refresh.js';
import { continuationOf } from '../db/runs.js';
import { survivorsOf } from '../pipeline/digest.js';
import { saidBefore, shapeAgain, startDigestRun } from '../pipeline/digestAgain.js';
import { INTERRUPTED_MESSAGE } from '../runs.js';
import { checkForDigest, digestCheckTokens, digestCheckUsd } from '../scopeCheck/ofCriteria.js';
import type { AnalysisSnapshot } from '../snapshot.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Continuation } from '../../shared/continuation.js';
import type { Id, Project, RunSummary } from '../../shared/types.js';

/** Whether the job that wrote a digest was stopped. Cancelled ones were ended by the user. */
function wasStopped({ kind, status, digestId, stats, error }: RunSummary): boolean {
  if (kind !== 'walk' && kind !== 'digest') return false;
  return status === 'failed' && !digestId && (stats.stopped === true || error === INTERRUPTED_MESSAGE);
}

/** The digest in the making as it was begun. What it asked by is its own: a combined selection has no criteria, and the project's can have changed. */
const shapeOf = ({ selectionId, snapshot, project }: { selectionId: Id; snapshot: AnalysisSnapshot; project: Project }) =>
  shapeAgain(selectionId, snapshot, project, {
    criteria: { topicStatement: valueOf(snapshot.topicStatement), coverage: valueOf(snapshot.coverage), filterRules: valueOf(snapshot.filterRules) },
    jev: snapshot.models.jev,
  });

/** The stopped run with what it can be continued from; else what stands in the way. */
function continuable(runId: Id) {
  const there = (found: Continuation = {}) => ({ there: found });
  const run = db.getRun(runId);
  if (!run) return there();
  const next = continuationOf(runId);
  if (next) return there({ runId: next });
  const { analysisId, selectionId } = run;
  if (!wasStopped(run) || !analysisId || !selectionId || !db.selectionRecord(selectionId)) return there();
  const snapshot = analysisSnapshot(analysisId);
  if (!snapshot) return there();
  const refreshId = refreshOfRun(runId);
  if (refreshId) return there({ refreshId });
  return { run, analysisId, selectionId, snapshot, project: db.getProject(run.projectId)! };
}

/** What can be done with the run: nothing, a run or a refresh to go to, or going on at a price. */
export async function continuationFor(runId: Id): Promise<Continuation> {
  const from = continuable(runId);
  if ('there' in from) return from.there;
  const again = await shapeOf(from);
  const survivors = await survivorsOf(from.selectionId);
  const known = saidBefore(from.analysisId, survivors);
  const cost = again.range(survivors, survivors.filter((p) => !known.has(p.id!)));
  const check = await digestCheckUsd(from.selectionId);
  const checkTokens = await digestCheckTokens(from.selectionId);
  const plus = (usd: number | null) => (usd === null || check === null ? null : usd + check);
  const tokens = (n?: number) => (n ?? 0) + checkTokens;
  return { costUsd: plus(cost.costUsd), costHighUsd: plus(cost.costHighUsd), ...(tokens(cost.tokensHigh) ? { tokens: tokens(cost.tokens), tokensHigh: tokens(cost.tokensHigh) } : {}) };
}

export type ContinueResult = { ok: true; runId: Id } | { ok: false; error: string; status: number };

/** Continues the digest; asked again, or for a run that was continued already, gives that run. */
export async function continueDigest(runId: Id): Promise<ContinueResult> {
  const refuse = (there: Continuation): ContinueResult => {
    if (there.runId) return { ok: true, runId: there.runId };
    const error = there.refreshId ? 'This digest is part of a refresh. Go on there.' : 'This run can’t be continued.';
    return { ok: false, error, status: 409 };
  };
  const from = continuable(runId);
  if ('there' in from) return refuse(from.there);
  const { cfg, shape } = await shapeOf(from);
  const survivors = await survivorsOf(from.selectionId);
  // Both can have happened while the posts were read: the selection deleted, or a second press.
  mustStillExist('selection', from.selectionId);
  const now = continuable(runId);
  if ('there' in now) return refuse(now.there);
  const held = refusedStart(shape.models.writer);
  if (held) return { ok: false, error: held, status: 400 };
  const known = saidBefore(from.analysisId, survivors);
  return {
    ok: true,
    runId: startDigestRun({ projectId: from.run.projectId, selectionId: from.selectionId, cfg, shape, survivors, known, startCheck: checkForDigest, earlier: from.run }),
  };
}
