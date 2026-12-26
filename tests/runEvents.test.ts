import { describe, expect, it, vi } from 'vitest';
import { listen, withEvent } from '../src/client/runs/runEvents.js';
import type { RunEvent } from '../src/shared/types.js';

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
  it('tells the end at “done” and at “error”, and skips a broken message', () => {
    const sources: { onmessage?: (e: { data: string }) => void }[] = [];
    vi.stubGlobal('EventSource', class {
      onmessage?: (e: { data: string }) => void;
      constructor() {
        sources.push(this);
      }
      close() {}
    });
    const added: number[] = [];
    let ends = 0;
    listen('r1', (e) => added.push(e.id), () => ends++);
    const send = (data: string) => sources[0].onmessage!({ data });
    send(JSON.stringify(event(1, 'phase', 'Writing')));
    send('{broken');
    send(JSON.stringify(event(2, 'done', 'Done')));
    send(JSON.stringify(event(3, 'error', 'It failed.')));
    expect(added).toEqual([1, 2, 3]);
    expect(ends).toBe(2);
    vi.unstubAllGlobals();
  });
});
