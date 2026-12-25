// The check of a question that starts (#148), however it starts: the form, a saved prompt or "Run
// now". It takes the check of its pair or starts one beside itself, and says why where none is made.
// Nothing here is waited for and nothing fails the run.

import * as db from '../db.js';
import { checkRecord, checksOf } from '../db/scopeChecks.js';
import { insertRunCheck, keepNote, setRunCheck } from '../db/runChecks.js';
import { errorMessage } from '../util.js';
import type { Column } from '../../shared/questions.js';
import type { Id } from '../../shared/types.js';
import { pairOf, startScopeCheck } from './job.js';
import { warm } from './facts.js';
import { noteOf } from './linked.js';
import { scopePrices } from './prices.js';
import { switchedOff } from './switches.js';

export const OFF_ONCE = 'The check was switched off for this question.';
export const OFF = { app: 'The check is switched off in the app.', project: 'The check is switched off for this project.' };
export const CITED = 'This question reads only the posts a result cites, whatever the selection left out.';

export interface Asked {
  question: string;
  columns: Column[];
  /** Read only the posts a result cites. */
  cited: boolean;
  /** Switched off for this one question. */
  off: boolean;
}

export function checkForRun(runId: Id, selectionId: Id, asked: Asked): void {
  try {
    link(runId, selectionId, asked);
  } catch (err) {
    console.error(`[run ${runId}] its scope check:`, errorMessage(err));
  }
}

function link(runId: Id, selectionId: Id, { question, columns, cited, off }: Asked): void {
  const selection = db.selectionRecord(selectionId);
  const project = selection && db.getProject(selection.projectId);
  if (!project) return;
  const none = (why: string) => insertRunCheck(runId, { why });
  if (cited) return none(CITED);
  if (off) return none(OFF_ONCE);
  const by = switchedOff(project);
  if (by) return none(OFF[by]);
  const request = { question, columns };
  const has = checksOf(selectionId, pairOf(request)).filter((c) => !c.superseded);
  const check = has.find((c) => c.status === 'done' || c.status === 'running') ?? has[0];
  if (check) return use(runId, check.id);
  insertRunCheck(runId, {});
  void Promise.all([scopePrices(selectionId), warm(selectionId)])
    .then(([prices]) => {
      // The run can be gone by now, with its selection or its project.
      if (!db.getRun(runId)) return;
      const started = startScopeCheck(selectionId, request, ...prices, true);
      if (started.ok) use(runId, started.checkId);
      else setRunCheck(runId, { why: started.error });
    })
    .catch((err) => console.error(`[run ${runId}] its scope check:`, errorMessage(err)));
}

/** Links a run to a check, and keeps what the note needs where that has ended already. */
export function use(runId: Id, checkId: Id): void {
  insertRunCheck(runId, {});
  setRunCheck(runId, { checkId });
  if (checkRecord(checkId)?.status !== 'running') {
    const note = noteOf(checkId);
    if (note) keepNote(checkId, note);
  }
}
