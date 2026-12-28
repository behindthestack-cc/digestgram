// The second question of a run with a walk topic of its own: once the walk is done, the selection
// with the criteria is made as any selection from another one is (#88), inside the run.

import * as db from '../db.js';
import { estimateAsk, jevPrice } from '../selections/estimate.js';
import { askedSnapshot, fillSelection } from '../selections/job.js';
import { planSelection } from '../selections/plan.js';
import { readSource } from '../selections/source.js';
import { SWITCHABLE_KINDS, type SelectionSettings } from '../../shared/selectionSettings.js';
import type { Id } from '../../shared/types.js';
import type { RunPlan } from './runPlan.js';
import type { WalkLedger } from './walkLedger.js';
import { heldAtStop } from '../stop.js';

/**
 * Makes the selection with the criteria from the walk's one, and points the run at it. Returns its id,
 * or null when the run has ended, cancelled or failed: the walk's selection and the collection stay
 * as they are, and the one with the criteria is incomplete.
 */
export async function makeCriteriaSelection(runId: Id, walkSelectionId: Id, plan: RunPlan, ledger: WalkLedger): Promise<Id | null> {
  const source = readSource(walkSelectionId);
  if (!source) throw new Error('The selection of the walk is gone.');
  const { topicStatement, coverage, filterRules } = plan.brief;
  const settings: SelectionSettings = {
    criteria: { topicStatement, coverage, filterRules },
    model: plan.jev.model,
    relevanceThreshold: plan.selection.relevanceThreshold,
    minSignal: plan.selection.minSignal,
    dropKinds: SWITCHABLE_KINDS.filter((k) => plan.selection.dropKinds.includes(k)),
    // The walk's own rules: its prefilter verdicts stand.
    prefilter: source.start.settings.prefilter,
  };
  const price = await jevPrice(settings.model);
  const asking = planSelection(source, settings);
  const { posts, requests, reused, costUsd } = estimateAsk(source, asking, price);
  const selectionId = db.createCriteriaSelection(runId, askedSnapshot(source, settings, asking));
  ledger.criteriaAsked({ posts, requests, reused, costUsd });
  const made = await fillSelection(ledger, selectionId, settings, asking, (kept) => ledger.criteriaKept(kept));
  ledger.criteriaKept(made.counts.kept);
  if (made.outcome === 'cancelled') ledger.cancelled();
  else if (made.outcome === 'failed') ledger.fail(made.why);
  else {
    await heldAtStop();
    db.finishSelection(selectionId);
    return selectionId;
  }
  return null;
}
