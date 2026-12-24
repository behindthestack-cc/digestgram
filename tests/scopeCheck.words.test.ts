import { describe, expect, it } from 'vitest';
import { measure } from '../src/server/scopeCheck/estimate.js';
import { measurementOf } from '../src/server/scopeCheck/view.js';
import { numbersSentence, resultSentence, wideSentence } from '../src/shared/scopeCheckWords.js';
import { DEFAULT_LIMITS, type GroupView, type ScopeMeasurement } from '../src/shared/scopeCheck.js';

/** What a check says (#145), from its numbers. */

function measurement(selected: [number, number, number], leftOut: [number, number, number]): ScopeMeasurement {
  const counts = {
    selected: { posts: selected[0], asked: selected[1], answered: selected[1], matching: selected[2] },
    leftOut: { posts: leftOut[0], asked: leftOut[1], answered: leftOut[1], matching: leftOut[2] },
  };
  const m = measure(counts, DEFAULT_LIMITS);
  const view = (k: 'selected' | 'leftOut'): GroupView => ({ ...counts[k], ...m[k] });
  return { state: m.state, selected: view('selected'), leftOut: view('leftOut'), share: m.share && { ...m.share, point: null }, results: m.results };
}

describe('the words of a check', () => {
  it('leads with the range when the check is not sure, and names what is left', () => {
    const m = measurement([360, 300, 180], [5000, 1200, 50]);
    expect(m.results.length).toBeGreaterThan(1);
    expect(resultSentence(m)).toMatch(/^Between \d+% and \d+% of the posts that matter are in the selection\. So either /);
    expect(resultSentence(m)).not.toMatch(/not sure/i);
  });

  it('says what is sure when nothing was found anywhere', () => {
    const m = measurement([74, 74, 0], [5500, 300, 0]);
    expect(resultSentence(m)).toContain('Jev found no post that matters: 0 among 74 selected posts and 0 among 300 left-out posts. There can still be up to 53');
    expect(resultSentence(m)).toContain('either the collection has too little on this, or the selection misses them');
  });

  it('says how many were left out, with the range', () => {
    expect(numbersSentence(measurement([300, 300, 200], [5000, 1200, 50]))).toMatch(/^About 208 posts that matter were left out \(between \d+ and \d+\); the selection has 200\./);
    expect(numbersSentence(measurement([20, 20, 18], [40, 40, 2]))).toBe('2 posts that matter were left out; the selection has 18.');
    expect(numbersSentence(measurement([20, 20, 18], [40, 40, 1]))).toBe('1 post that matters was left out; the selection has 18.');
  });

  it('says why the range is wide for a small selection', () => {
    expect(wideSentence(measurement([74, 74, 40], [5000, 1200, 3]))).toContain('because the selection has few posts that matter (40)');
    expect(wideSentence(measurement([20, 20, 18], [40, 40, 2]))).toBeNull();
  });

  it('keeps measurementOf a pure function of a stored result', () => {
    const m = measurement([1, 1, 1], [0, 0, 0]);
    expect(measurementOf({ result: JSON.stringify(m) } as never)).toEqual(m);
  });
});
