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

/** Stops listening when called. */
export interface Listening {
  (): void;
  /**
   * An answer about the run came: listens again, after the last event received, where the connection was
   * closed. Says whether it isn't open, so that the beat has to go on, also for a run that has ended.
   */
  answered(): boolean;
}

/** `readyState` of an `EventSource`: connected, and closed for good, as after a 404, a 500 or a proxy’s 502. */
const OPEN = 1;
const CLOSED = 2;

/**
 * Listens to the events of a run, from its first one on. `ask` asks how the run stands: it is called when
 * the events tell its end, and when a connection that was open is closed. A connection that is lost is
 * tried again by the browser itself.
 */
export function listen(runId: string, add: (ev: RunEvent) => void, ask: () => void): Listening {
  let source: EventSource;
  let last = 0;
  let left = false;
  const open = () => {
    const own = new EventSource(`/api/runs/${runId}/events${last ? `?after=${last}` : ''}`);
    let wasOpen = false;
    own.onopen = () => (wasOpen = true);
    // One that never was open is opened again at the next beat: asking now would leave no pause.
    own.onerror = () => {
      if (wasOpen && own.readyState === CLOSED) ask();
    };
    own.onmessage = (e) => {
      try {
        const ev = JSON.parse(e.data) as RunEvent;
        last = Math.max(last, ev.id);
        add(ev);
        if (ev.type === 'done' || ev.type === 'error') ask();
      } catch {
        /* ignore malformed frame */
      }
    };
    source = own;
  };
  open();
  return Object.assign(
    () => {
      left = true;
      source.close();
    },
    {
      answered: () => {
        if (left) return false;
        if (source.readyState === CLOSED) open();
        return source.readyState !== OPEN;
      },
    },
  );
}
