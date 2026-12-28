/**
 * The browser's `EventSource` as far as the client uses it, with nothing kinder than the real one: a
 * closed source stays closed and says nothing more, a dropped connection is tried again by the source
 * itself (`readyState` 0), and a connection begins with 2,000 stored events at most, counted from `after`.
 * The server sends nothing at all before its first event or ping, so without an event it isn't open yet.
 */
import { vi } from 'vitest';
import type { RunEvent } from '../../src/shared/types.js';

export class FakeEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  readyState = FakeEventSource.CONNECTING;
  onopen?: () => void;
  onerror?: () => void;
  onmessage?: (e: { data: string }) => void;

  constructor(readonly url: string) {}

  get runId(): string {
    return this.url.split('/')[3]!.split('?')[0]!;
  }

  /** The server takes the connection and sends what it has stored. */
  open(stored: RunEvent[]): void {
    const after = Number(new URL(this.url, 'http://server').searchParams.get('after') ?? 0);
    const events = stored.filter((e) => e.id > after).slice(0, 2000);
    if (events.length > 0) this.ping();
    for (const ev of events) this.send(JSON.stringify(ev));
  }

  /** The first the server sends, which opens the connection: every 15 seconds it sends a ping. */
  ping(): void {
    if (this.readyState !== FakeEventSource.CONNECTING) return;
    this.readyState = FakeEventSource.OPEN;
    this.onopen?.();
  }

  send(data: string): void {
    if (this.readyState === FakeEventSource.OPEN) this.onmessage?.({ data });
  }

  /** The server answers with an error, such as a 404, a 500 or a proxy’s 502: the source is closed for good. */
  refuse(): void {
    if (this.readyState === FakeEventSource.CLOSED) return;
    this.readyState = FakeEventSource.CLOSED;
    this.onerror?.();
  }

  /** The connection is lost or refused: the source tries again by itself. */
  drop(): void {
    if (this.readyState === FakeEventSource.CLOSED) return;
    this.readyState = FakeEventSource.CONNECTING;
    this.onerror?.();
  }

  close(): void {
    this.readyState = FakeEventSource.CLOSED;
  }
}

/** Puts it in place of the browser's, and gives every source that was opened. `connect` is told of each. */
export function stubEventSource(connect: (source: FakeEventSource) => void = () => {}): FakeEventSource[] {
  const sources: FakeEventSource[] = [];
  vi.stubGlobal(
    'EventSource',
    class extends FakeEventSource {
      constructor(url: string) {
        super(url);
        sources.push(this);
        connect(this);
      }
    },
  );
  return sources;
}
