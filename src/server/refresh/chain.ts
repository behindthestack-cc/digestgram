// The chain of a refresh: only it starts the next step. It goes on by itself while this server runs it;
// after a restart nothing that costs money or asks Telegram starts until the user says “Go on”.

import * as db from '../db.js';
import { getRefresh, saveStep } from '../db/refresh.js';
import { subscribe, cancelRun } from '../runs.js';
import { errorMessage } from '../util.js';
import type { RefreshState } from '../../shared/refresh.js';
import type { Id, RunSummary } from '../../shared/types.js';
import { beginStep, completeStep, completeWalk } from './steps.js';
import type { StoredPlan, StoredStep } from './types.js';
import { asJob, heldAtStop } from '../stop.js';
import { holdingSource } from '../models/roles.js';

export type Refresh = NonNullable<ReturnType<typeof load>>;

const driving = new Set<Id>();
const cancelled = new Set<Id>();
const STOPPED = 'The server stopped during this step.';

const load = (id: Id) => getRefresh<StoredPlan, StoredStep>(id);

/** The refresh with what a stopped server left open said as it is. */
export function readRefresh(id: Id): Refresh | null {
  const refresh = load(id);
  if (!refresh || driving.has(id)) return refresh;
  refresh.steps.forEach((step, i) => {
    if (step.state !== 'running') return;
    const run = step.runId ? db.getRun(step.runId) : null;
    if (run?.status === 'running') return;
    ended(step, run);
    saveStep(id, i + 1, step);
  });
  return refresh;
}

export function stateOf(refresh: Refresh): RefreshState {
  const next = refresh.steps.find((s) => s.state !== 'done');
  if (!next) return 'done';
  if (next.state === 'asking') return 'asking';
  return driving.has(refresh.id) || next.state === 'running' ? 'running' : 'stopped';
}

function ended(step: StoredStep, run: RunSummary | null): void {
  if (run?.status === 'done') {
    step.error = completeStep(step, run);
    step.state = step.error ? 'failed' : 'done';
    return;
  }
  step.state = run?.status === 'cancelled' ? 'cancelled' : 'failed';
  step.error = run ? (run.error ?? null) : STOPPED;
}

const whenEnded = (runId: Id): Promise<RunSummary | null> =>
  new Promise((resolve) => {
    let off = () => {};
    const look = () => {
      const run = db.getRun(runId);
      if (run?.status === 'running') return;
      off();
      resolve(run);
    };
    off = subscribe(runId, look);
    look();
  });

/** Does the steps one after the other until one asks, fails or is cancelled. */
export function drive(id: Id): void {
  if (driving.has(id)) return;
  driving.add(id);
  void holdingSource(() => asJob(() => loop(id)))
    .catch((err) => console.error(`[refresh ${id}] crashed:`, errorMessage(err)))
    .finally(() => {
      driving.delete(id);
      cancelled.delete(id);
    });
}

async function loop(id: Id): Promise<void> {
  for (;;) {
    const refresh = load(id);
    if (!refresh) return;
    const at = refresh.steps.findIndex((s) => s.state !== 'done');
    const step = refresh.steps[at];
    if (!step || step.state !== 'waiting') return;
    const save = () => saveStep(id, at + 1, step);
    await heldAtStop(); // no next step begins
    if (cancelled.has(id)) {
      step.state = 'cancelled';
      return save();
    }
    step.state = 'running';
    save();
    try {
      const begun = await beginStep({ refreshId: id, projectId: refresh.projectId, steps: refresh.steps }, step);
      if ('error' in begun) {
        step.state = 'failed';
        step.error = begun.error;
      } else if ('ask' in begun) {
        // Said while its price was worked out.
        step.state = cancelled.has(id) ? 'cancelled' : 'asking';
        step.asked = begun.ask;
      } else if ('done' in begun) step.state = 'done';
      else {
        step.runId = begun.run;
        save();
        if (cancelled.has(id)) cancelRun(begun.run);
        ended(step, await whenEnded(begun.run));
      }
    } catch (err) {
      step.state = 'failed';
      step.error = errorMessage(err);
    }
    // What the stop broke off stays under way: the next start says so.
    await heldAtStop();
    // The project, and with it the refresh, may have been deleted meanwhile.
    if (!load(id)) return;
    save();
    if (step.state !== 'done') return;
  }
}

export function cancelRefresh(refresh: Refresh): void {
  const at = refresh.steps.findIndex((s) => s.state !== 'done');
  const step = refresh.steps[at];
  if (!step) return;
  if (driving.has(refresh.id)) {
    cancelled.add(refresh.id);
    if (step.runId && db.getRun(step.runId)?.status === 'running') cancelRun(step.runId);
    return;
  }
  step.state = 'cancelled';
  saveStep(refresh.id, at + 1, step);
}

export type GoOn = { walk?: 'again' | 'incomplete' };

/** The collection of a walk that broke off while it read, which can be walked again or taken as it is; '' where it is gone. */
export function brokenWalk(step: StoredStep): Id | null {
  if (step.spec.kind !== 'walk' || !step.runId || !['failed', 'cancelled'].includes(step.state)) return null;
  const id = db.getRun(step.runId)?.collectionId ?? '';
  // Read to its end, only the selection with the criteria is missing, and that has a step of its own.
  return db.collectionStatus(id) === 'finished' ? null : id;
}

/** Goes on with the first step that isn't done; says why not where it can't. */
export function goOn(refresh: Refresh, { walk }: GoOn): string | null {
  const at = refresh.steps.findIndex((s) => s.state !== 'done');
  const step = refresh.steps[at];
  if (!step) return 'Every step is done.';
  if (driving.has(refresh.id) || (step.runId && db.getRun(step.runId)?.status === 'running')) return 'The refresh is going on already.';
  const { spec } = step;
  const broken = brokenWalk(step);
  if (step.state === 'asking') step.approved = { highUsd: step.asked!.nowHighUsd };
  step.state = 'waiting';
  step.error = null;
  if (spec.kind === 'walk' && step.runId) {
    const read = broken ?? db.getRun(step.runId)?.collectionId;
    if (broken !== null && !walk) {
      return 'The walk broke off and can’t be resumed: say whether to walk again or to go on with the incomplete collection.';
    }
    if (broken !== null && walk === 'again') {
      // What the broken walk asked isn't asked again.
      if (broken) spec.of = { ...spec.of, also: [...(spec.of.also ?? []), broken] };
      step.runId = null;
      step.result = null;
    } else {
      if (!read) return 'The incomplete collection is gone. Walk again.';
      completeWalk(step, spec, read);
      step.state = 'done';
      if (broken) step.notes = [...step.notes, 'Gone on with the incomplete collection.'];
    }
  }
  saveStep(refresh.id, at + 1, step);
  drive(refresh.id);
  return null;
}
