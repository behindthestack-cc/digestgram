// The check that starts by itself (#148). The server decides, not the page: whatever tabs are open,
// a question of a selection is checked by itself once, and of the checks that started by themselves
// only the newest question's runs.

import * as db from '../db.js';
import { markSuperseded, unusedAutomatic } from '../db/scopeChecks.js';
import { cancelRun } from '../pipeline/runLedger.js';
import type { Price } from '../selections/estimate.js';
import type { Id } from '../../shared/types.js';
import { checkFor, startScopeCheck, type Refusal } from './job.js';
import type { CheckRequest } from './request.js';
import { switchedOff } from './switches.js';

export interface Auto {
  /** started: a new check; known: the question has one; off: switched off; refused: none can be made. */
  state: 'started' | 'known' | 'off' | 'refused';
  checkId: Id | null;
}

const none = (state: Auto['state']): { ok: true; auto: Auto } => ({ ok: true, auto: { state, checkId: null } });

export function startByItself(selectionId: Id, request: CheckRequest, prices: [Price | null, Price | null, Price | null]): { ok: true; auto: Auto } | Refusal {
  const selection = db.selectionRecord(selectionId);
  if (!selection) return { ok: false, error: 'Selection not found.', status: 404 };
  const project = db.getProject(selection.projectId);
  if (!project || switchedOff(project)) return none('off');
  const has = checkFor(selectionId, request);
  // Before the new one starts: what an earlier question's check would still ask isn't wanted.
  for (const check of unusedAutomatic(selectionId)) {
    if (check.id === has?.id) continue;
    markSuperseded(check.id);
    cancelRun(check.runId);
  }
  if (has) return { ok: true, auto: { state: 'known', checkId: has.id } };
  const started = startScopeCheck(selectionId, request, ...prices, true);
  if (!started.ok) return none('refused');
  return { ok: true, auto: { state: started.existing ? 'known' : 'started', checkId: started.checkId } };
}
