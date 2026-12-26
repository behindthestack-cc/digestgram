import { appendEvent, listEvents } from '../db/events.js';
import type { Id, RunEvent } from '../../shared/types.js';

type Listener = (ev: RunEvent) => void;

const listeners = new Map<Id, Set<Listener>>();

/** Persist a run event and push it to every live subscriber. */
export function publish(runId: Id, ev: Omit<RunEvent, 'id' | 'ts'>): RunEvent {
  const stored = appendEvent(runId, ev);
  const set = listeners.get(runId);
  if (set) {
    for (const fn of set) {
      try {
        fn(stored);
      } catch {
        /* a broken listener must not break the pipeline */
      }
    }
  }
  return stored;
}

export function subscribe(runId: Id, fn: Listener): () => void {
  let set = listeners.get(runId);
  if (!set) {
    set = new Set();
    listeners.set(runId, set);
  }
  set.add(fn);
  return () => {
    const current = listeners.get(runId);
    if (!current) return;
    current.delete(fn);
    if (current.size === 0) listeners.delete(runId);
  };
}

/** Replay persisted events (used when a browser opens a run that is already in flight). */
export function replay(runId: Id, fn: Listener, afterId = 0): void {
  for (const ev of listEvents(runId, afterId)) fn(ev);
}
