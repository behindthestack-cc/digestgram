// The check of a question that starts (#148), however it starts: the form, a saved prompt or "Run
// now". It takes the check of its question or starts one beside itself, and says why where none is
// made. Nothing here is waited for and nothing fails the run.

import * as db from '../db.js';
import { checkRecord } from '../db/scopeChecks.js';
import { insertRunCheck, keepNote, setRunCheck, wantsCheck } from '../db/runChecks.js';
import { NONE_FOR_COMMENTS } from '../../shared/checkWords.js';
import { errorMessage } from '../util.js';
import type { Column } from '../../shared/questions.js';
import type { Id } from '../../shared/types.js';
import { checkFor, startScopeCheck } from './job.js';
import { warm } from './facts.js';
import { noteOf } from './linked.js';
import { scopePrices } from './prices.js';
import { switchedOff } from './switches.js';

const OFF_ONCE = 'The check was switched off for this question.';
export const OFF = { app: 'The check is switched off in the app.', project: 'The check is switched off for this project.' };
const CITED = 'This question reads only the posts a result cites, whatever the selection left out.';
const NOT_STARTED = 'The check couldn’t be started.';

export interface Asked {
  question: string;
  columns: Column[];
  /** Read only the posts a result cites. */
  cited: boolean;
  /** Switched off for this one question. */
  off: boolean;
  /** The prompt it is based on needs comments. */
  aboutComments: boolean;
}

/** Has `link` find or start the check of a run: whatever goes wrong with it is said there, and only there. */
export function beside(runId: Id, link: () => Promise<void>): void {
  insertRunCheck(runId);
  link().catch((err) => {
    console.error(`[run ${runId}] its scope check:`, errorMessage(err));
    setRunCheck(runId, { why: NOT_STARTED });
  });
}

export const checkForRun = (runId: Id, selectionId: Id, asked: Asked): void => beside(runId, () => link(runId, selectionId, asked));

async function link(runId: Id, selectionId: Id, { question, columns, cited, off, aboutComments }: Asked): Promise<void> {
  const project = db.getProject(db.selectionRecord(selectionId)!.projectId)!;
  const none = (why: string) => setRunCheck(runId, { why });
  if (cited) return none(CITED);
  const request = { question, columns };
  const has = checkFor(selectionId, request);
  // What a check found is told however the switches stand now: they are about starting one.
  if (has?.status === 'done' || has?.status === 'running') return use(runId, has.id);
  if (off) return none(OFF_ONCE);
  const by = switchedOff(project);
  if (by) return none(OFF[by]);
  if (has) return use(runId, has.id);
  // Only by hand: the check looks at the posts, which such a question isn't about.
  if (aboutComments) return none(NONE_FOR_COMMENTS);
  const [prices] = await Promise.all([scopePrices(selectionId), warm(selectionId)]);
  if (!wantsCheck(runId)) return;
  const started = startScopeCheck(selectionId, request, ...prices, true);
  if (started.ok) use(runId, started.checkId);
  else none(started.error);
}

/** Links a run to a check, and keeps what the note needs where that has ended already. */
export function use(runId: Id, checkId: Id): void {
  setRunCheck(runId, { checkId });
  if (checkRecord(checkId)?.status !== 'running') {
    const note = noteOf(checkId);
    if (note) keepNote(checkId, note);
  }
}
