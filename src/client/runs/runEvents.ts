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
