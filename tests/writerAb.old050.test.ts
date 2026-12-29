import { describe, expect, it } from 'vitest';
import { parseFilterResponse } from '../scripts/writerAb/old050/llmFilter.js';

describe('parseFilterResponse', () => {
  it('reads the documented shape', () => {
    const items = parseFilterResponse(
      '{"items":[{"id":"p0","keep":true,"gist":"A gist","topic":"ai","importance":4}]}',
    );
    expect(items).toEqual([{ id: 'p0', keep: true, gist: 'A gist', topic: 'ai', importance: 4 }]);
  });

  it('accepts a bare array', () => {
    const items = parseFilterResponse('[{"id":"p1","keep":false,"gist":"","topic":"","importance":2}]');
    expect(items[0]!.id).toBe('p1');
    expect(items[0]!.keep).toBe(false);
  });

  it('clamps out-of-range importance instead of rejecting the batch', () => {
    // Regression: a live batch of 20 posts was thrown away because the model answered
    // importance 0 and 0.5, which failed a min(1) schema.
    const items = parseFilterResponse(
      '{"items":[{"id":"p0","importance":0},{"id":"p1","importance":0.5},{"id":"p2","importance":9},{"id":"p3"}]}',
    );
    expect(items.map((i) => i.importance)).toEqual([1, 1, 5, 3]);
  });

  it('coerces sloppy types', () => {
    const items = parseFilterResponse(
      '{"items":[{"id":7,"keep":"false","gist":"g","topic":"t","importance":"high"},' +
        '{"id":"p1","keep":0,"importance":null},{"id":"p2","keep":"yes","importance":"4.6"}]}',
    );
    expect(items[0]).toEqual({ id: '7', keep: false, gist: 'g', topic: 't', importance: 3 });
    expect(items[1]).toEqual({ id: 'p1', keep: false, gist: '', topic: '', importance: 3 });
    expect(items[2]).toEqual({ id: 'p2', keep: true, gist: '', topic: '', importance: 5 });
  });

  it('still rejects a response that is not a list of items', () => {
    expect(() => parseFilterResponse('{"items":"nope"}')).toThrow();
  });
});
