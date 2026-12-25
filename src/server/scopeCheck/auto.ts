// The check that starts by itself (#148). The server decides, not the page: whatever tabs are open,
// a pair of selection and question for the posts is asked by itself once, and of the checks that
// started by themselves only the newest question's runs.

import * as db from '../db.js';
import { checksOf, markSuperseded, unusedAutomatic } from '../db/scopeChecks.js';
import { cancelRun } from '../pipeline/runLedger.js';
import type { Price } from '../selections/estimate.js';
import type { Id } from '../../shared/types.js';
import { pairOf, startScopeCheck, type Refusal } from './job.js';
import type { CheckRequest } from './request.js';
import { switchedOff } from './switches.js';

export interface Auto {
  /** started: a new check; known: the pair has one; off: switched off; refused: none can be made. */
  state: 'started' | 'known' | 'off' | 'refused';
  checkId: Id | null;
}

const none = (state: Auto['state']): { ok: true; auto: Auto } => ({ ok: true, auto: { state, checkId: null } });

export function startByItself(selectionId: Id, request: CheckRequest, prices: [Price | null, Price | null, Price | null]): { ok: true; auto: Auto } | Refusal {
  const selection = db.selectionRecord(selectionId);
  if (!selection) return { ok: false, error: 'Selection not found.', status: 404 };
  const project = db.getProject(selection.projectId);
  if (!project || switchedOff(project)) return none('off');
  const pair = pairOf(request);
  // Before the new one starts: what an earlier question's check would still ask isn't wanted.
  for (const check of unusedAutomatic(selectionId)) {
    if (check.pairKey === pair) continue;
    markSuperseded(check.id);
    cancelRun(check.runId);
  }
  const has = checksOf(selectionId, pair).find((c) => !c.superseded || c.status === 'running');
  if (has) return { ok: true, auto: { state: 'known', checkId: has.id } };
  const started = startScopeCheck(selectionId, request, ...prices, true);
  if (!started.ok) return none('refused');
  return { ok: true, auto: { state: started.existing ? 'known' : 'started', checkId: started.checkId } };
}
