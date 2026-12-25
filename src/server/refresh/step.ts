// What the kinds of step share: how one begins, what stands for what of the old collection, and the
// question before it costs more than was shown.

import * as db from '../db.js';
import { isWithoutAnswer } from '../../shared/verdicts.js';
import type { Id, Project } from '../../shared/types.js';
import type { StoredStep } from './types.js';

export interface Chain {
  refreshId: Id;
  projectId: Id;
  steps: StoredStep[];
}

export type Begun =
  | { run: Id }
  /** There is nothing to do, or it is there already. */
  | { done: true }
  | { ask: { nowUsd: number | null; nowHighUsd: number | null } }
  | { error: string };

export function projectOf(id: Id): Project {
  const found = db.getProject(id);
  if (!found) throw new Error('Project not found.');
  return found;
}

/** The new selection that stands for an old one, as far as the steps have made it. */
export const counterpart = (chain: Chain, oldId: Id): Id | null => chain.steps.find((s) => s.made[oldId])?.made[oldId] ?? null;

/** Whether a selection was judged to its end and kept no post, so that nothing can be done with it, and nothing is wrong. */
export function nothingKept(selectionId: Id): boolean {
  if (db.selectionRecord(selectionId)?.status === 'being_made' || db.listPosts(selectionId, { stage: 'jev' }).length > 0) return false;
  return !db.listPosts(selectionId).some((p) => p.prefilter !== 'drop' && (!p.jev || isWithoutAnswer(p.jev.reason)));
}

/** Asks before a step that costs money, unless its upper end is within what was shown or said “go on” to. */
export function gate(step: StoredStep, now: { nowUsd: number | null; nowHighUsd: number | null }): { ask: typeof now } | null {
  const high = now.nowHighUsd;
  if (high === 0) return null;
  const within = (limit: number | null) => high !== null && limit !== null && high <= limit;
  if (within(step.shownHighUsd)) return null;
  if (step.approved && (step.approved.highUsd === null ? high === null : within(step.approved.highUsd))) return null;
  return { ask: now };
}
