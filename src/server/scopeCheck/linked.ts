// What a question or a digest says of its check (#148): the check as it is, and once it has ended what
// was kept of it, so that it can still be told when the check is gone.

import { tokensOf } from '../../shared/subscription.js';
import { checkOfRun, keepNote, runCheckOfAnalysis, runCheckOfDigest, writtenToOwnInstructions, type RunCheck } from '../db/runChecks.js';
import type { CheckNote, LinkedCheck } from '../../shared/linkedCheck.js';
import type { Id } from '../../shared/types.js';
import { postsToRead } from '../../shared/scopeCheckWords.js';
import { scopeView } from './view.js';

export function noteOf(checkId: Id): CheckNote | null {
  const view = scopeView(checkId);
  if (!view) return null;
  const { id, runId, status, about, error, postQuestion, ownQuestion, model, limits, costUsd, createdAt, measurement, reading, smaller, toJudge = [] } = view;
  // The posts of the list on the page that nobody has answered for (#167): the others were read.
  const toRead = status === 'done' && postsToRead(measurement, toJudge.filter((p) => p.matters === null).map(() => ({ second: true })));
  return { id, runId, status, about, error, postQuestion, ownQuestion, model, limits, costUsd, ...tokensOf(view), createdAt, measurement, reading, smaller, ...(toRead ? { toRead } : {}) };
}

/** When the run of a check has ended. */
export function keepNoteOfRun(runId: Id): void {
  const checkId = checkOfRun(runId);
  const note = checkId && noteOf(checkId);
  if (note) keepNote(note.id, note);
}

function linked(of: RunCheck | null): LinkedCheck {
  if (!of) return { known: false, check: null, why: null };
  const check = of.note ? (JSON.parse(of.note) as CheckNote) : of.checkId ? noteOf(of.checkId) : null;
  return { known: true, check, why: of.why };
}

export const checkOfAnalysis = (analysisId: Id): LinkedCheck => linked(runCheckOfAnalysis(analysisId));
export function checkOfDigest(digestId: Id): LinkedCheck {
  const of = linked(runCheckOfDigest(digestId));
  return of.known && writtenToOwnInstructions(digestId) ? { ...of, ownWriter: true } : of;
}
