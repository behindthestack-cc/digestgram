import { afterEach, describe, expect, it, vi } from 'vitest';
import { listen, withEvent } from '../src/client/runs/runEvents.js';
import type { RunEvent } from '../src/shared/types.js';
import { stubEventSource } from './helpers/fakeEventSource.js';

const event = (id: number, type: RunEvent['type'], message: string): RunEvent =>
  ({ id, ts: 1_766_561_841_000, type, level: type === 'error' ? 'error' : 'info', message });

describe('the events a run page shows', () => {
  const failed = [event(1, 'phase', 'Writing the digest'), event(2, 'error', 'It failed.'), event(3, 'error', 'It failed.')];
  const shown = (events: RunEvent[]) => events.reduce<RunEvent[]>(withEvent, []).map((e) => e.id);

  it('hold the failure of a run once, although the run stores it as an error and as its end', () => {
    expect(shown(failed)).toEqual([1, 2]);
  });

  it('stay the same when the stream starts over', () => {
    expect(shown([...failed, ...failed])).toEqual([1, 2]);
  });

  it('keep other messages that repeat, and two different errors', () => {
    expect(shown([event(1, 'llm', 'Same'), event(2, 'llm', 'Same'), event(3, 'error', 'One'), event(4, 'error', 'Two')])).toEqual([1, 2, 3, 4]);
  });
});

describe('the stream of a run’s events', () => {
  it('tells the end at “done” and at “error”, skips a broken message, and is closed when the page is left', () => {
    const sources: { url: string; open: boolean; onmessage?: (e: { data: string }) => void }[] = [];
    vi.stubGlobal('EventSource', class {
      onmessage?: (e: { data: string }) => void;
      open = true;
      constructor(readonly url: string) {
        sources.push(this);
      }
      close() {
        this.open = false;
      }
    });
    const added: number[] = [];
    let ends = 0;
    const stop = listen('r1', (e) => added.push(e.id), () => ends++);
    const send = (data: string) => sources[0]!.onmessage!({ data });
    send(JSON.stringify(event(1, 'phase', 'Writing')));
    send('{broken');
    send(JSON.stringify(event(2, 'done', 'Done')));
    send(JSON.stringify(event(3, 'error', 'It failed.')));
    expect(added).toEqual([1, 2, 3]);
    expect(ends).toBe(2);
    expect(sources).toMatchObject([{ url: '/api/runs/r1/events', open: true }]);
    // A browser has only a few connections to one server: pages that kept theirs would stop the next ones.
    stop();
    expect(sources[0]!.open).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe('a stream of a run’s events whose connection is closed', () => {
  /** What the server has stored of the run: more than one connection begins with. */
  const stored = Array.from({ length: 2500 }, (_, i) => event(i + 1, 'log', `Line ${i + 1}`));
  const listening = () => {
    const sources = stubEventSource();
    const added: number[] = [];
    const stream = listen('r1', (e) => added.push(e.id), () => {});
    return { sources, added, stream };
  };
  afterEach(() => void vi.unstubAllGlobals());

  it('is listened to again, when an answer about the run comes, after the last event received', () => {
    const { sources, added, stream } = listening();
    sources[0]!.refuse();
    expect(stream.answered()).toBe(true);
    expect(sources.map((s) => s.url)).toEqual(['/api/runs/r1/events', '/api/runs/r1/events']);
    sources[1]!.open(stored);
    sources[1]!.refuse();
    stream.answered();
    expect(sources[2]!.url).toBe('/api/runs/r1/events?after=2000');
    sources[2]!.open(stored);
    expect(added).toEqual(stored.map((e) => e.id));
    // It is open: the beat need not go on for it.
    expect(stream.answered()).toBe(false);
    // With nothing new to send, the server says nothing before its first ping.
    sources[2]!.refuse();
    stream.answered();
    sources[3]!.open(stored);
    expect(stream.answered()).toBe(true);
    sources[3]!.ping();
    expect(stream.answered()).toBe(false);
    expect(sources).toHaveLength(4);
    stream();
  });

  it('is left alone while it reconnects by itself, and the beat goes on until it is open', () => {
    const { sources, stream } = listening();
    sources[0]!.open(stored);
    sources[0]!.drop();
    expect(stream.answered()).toBe(true);
    expect(sources).toHaveLength(1);
    stream();
  });

  it('asks about the run when a connection that was open is closed, so that an ended run’s log goes on', () => {
    const sources = stubEventSource();
    let asked = 0;
    const stream = listen('r1', () => {}, () => asked++);
    // Never open: the beat that opened it goes on, and asking here would ask without a pause.
    sources[0]!.refuse();
    expect(asked).toBe(0);
    stream.answered();
    sources[1]!.open(stored.slice(0, 1));
    sources[1]!.drop();
    expect(asked).toBe(0);
    sources[1]!.refuse();
    expect(asked).toBe(1);
    stream();
  });

  it('is not opened again after the page was left', () => {
    const { sources, stream } = listening();
    sources[0]!.refuse();
    stream();
    expect(stream.answered()).toBe(false);
    expect(sources).toHaveLength(1);
  });
});
