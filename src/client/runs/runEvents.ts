import type { RunEvent } from '../../shared/types';

/**
 * The events of a run with one more from the stream, which starts over after a lost connection.
 * A failed run stores its error twice, as the error and as its end; the page shows it once.
 */
export function withEvent(events: RunEvent[], ev: RunEvent): RunEvent[] {
  const last = events.at(-1);
  const repeatsError = ev.type === 'error' && last?.type === 'error' && last.message === ev.message;
  if (repeatsError || events.some((x) => x.id === ev.id)) return events;
  return [...events.slice(-1999), ev];
}

/** Listens to the events of a run, from its first one on; `ended` is called when they tell its end. Returns how to stop. */
export function listen(runId: string, add: (ev: RunEvent) => void, ended: () => void): () => void {
  const source = new EventSource(`/api/runs/${runId}/events`);
  source.onmessage = (e) => {
    try {
      const ev = JSON.parse(e.data) as RunEvent;
      add(ev);
      if (ev.type === 'done' || ev.type === 'error') ended();
    } catch {
      /* ignore malformed frame */
    }
  };
  return () => source.close();
}
