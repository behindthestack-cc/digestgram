// The chain of a refresh: only it starts the next step. It goes on by itself while this server runs it;
// after a restart nothing that costs money or asks Telegram starts until the user says “Go on”.

import * as db from '../db.js';
import { getRefresh, saveStep } from '../db/refresh.js';
import { subscribe } from '../events.js';
import { cancelRun } from '../pipeline/runLedger.js';
import { errorMessage } from '../util.js';
import type { RefreshState } from '../../shared/refresh.js';
import type { Id, RunSummary } from '../../shared/types.js';
import { beginStep, completeStep, completeWalk } from './steps.js';
import type { StoredPlan, StoredStep } from './types.js';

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
  void loop(id)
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
        step.state = 'asking';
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

/** Goes on with the first step that isn't done; says why not where it can't. */
export function goOn(refresh: Refresh, { walk }: GoOn): string | null {
  if (driving.has(refresh.id)) return 'The refresh is going on already.';
  const at = refresh.steps.findIndex((s) => s.state !== 'done');
  const step = refresh.steps[at];
  if (!step) return 'Every step is done.';
  if (step.state === 'asking') step.approved = { highUsd: step.asked!.nowHighUsd };
  step.state = 'waiting';
  step.error = null;
  if (step.spec.kind === 'walk' && step.runId) {
    const run = db.getRun(step.runId);
    if (!walk) {
      return 'The walk broke off and can’t be resumed: say whether to walk again or to go on with the incomplete collection.';
    }
    if (walk === 'incomplete') {
      if (!run?.collectionId) return 'The incomplete collection is gone. Walk again.';
      completeWalk(step, run.collectionId, run.selectionId);
      step.state = 'done';
      step.notes = ['Gone on with the incomplete collection.'];
    } else if (run?.collectionId) {
      // What the broken walk asked isn't asked again.
      step.spec.of = { ...step.spec.of, also: [...(step.spec.of.also ?? []), run.collectionId] };
      step.runId = null;
      step.result = null;
    }
  }
  saveStep(refresh.id, at + 1, step);
  drive(refresh.id);
  return null;
}
