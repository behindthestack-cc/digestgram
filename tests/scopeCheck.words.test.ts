import { describe, expect, it } from 'vitest';
import { measure } from '../src/server/scopeCheck/estimate.js';
import { measurementOf } from '../src/server/scopeCheck/view.js';
import { numbersSentence, rangeMeans, rareSentence, resultSentence, wideSentence } from '../src/shared/scopeCheckWords.js';
import { DEFAULT_LIMITS, type GroupView, type ScopeMeasurement } from '../src/shared/scopeCheck.js';

/** What a check says (#145), from its numbers. */

function measurement(selected: [number, number, number], leftOut: [number, number, number]): ScopeMeasurement {
  const counts = {
    selected: { posts: selected[0], asked: selected[1], answered: selected[1], matching: selected[2], refused: 0 },
    leftOut: { posts: leftOut[0], asked: leftOut[1], answered: leftOut[1], matching: leftOut[2], refused: 0 },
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
    expect(resultSentence(m)).toContain('Jev found no post that matters: 0 among 74 selected posts and 0 among 300 left-out posts. There can still be up to 53 among the left-out posts.');
    // The same is not said twice.
    expect(numbersSentence(m)).toBeNull();
    expect(wideSentence(m)).toBeNull();
    expect(resultSentence(m)).toContain('either the collection has too little on this, or the selection misses them');
  });

  it('says neither what cannot be nor “0 among 0” when nothing was left out', () => {
    const none = resultSentence(measurement([10_000, 300, 0], [0, 0, 0]));
    expect(none).toBe('Jev found no post that matters: 0 among 300 selected posts. There can still be up to 97 among the selected posts. So either the question fits or the collection has too little on this.');
    const few = resultSentence(measurement([1000, 300, 6], [0, 0, 0]));
    expect(few).toBe('All of the posts that matter are in the selection. So either the question fits or the collection has too little on this.');
  });

  it('gives an upper end and not “about 0” for a selection in which nothing was found', () => {
    expect(numbersSentence(measurement([5000, 300, 0], [5000, 1200, 300]))).toMatch(/; the selection has at most \d+\.$/);
  });

  it('explains the range only where there is one', () => {
    expect(rangeMeans(measurement([360, 300, 180], [5000, 1200, 50]))).toContain('9 of 10');
    const exact = measurement([20, 20, 18], [40, 40, 2]);
    expect(rangeMeans(exact)).toBeNull();
    const refused = { ...exact, leftOut: { ...exact.leftOut, answered: 37, refused: 3, high: 5 } };
    expect(rangeMeans(refused)).toBe('Jev refused 3 posts. All of them may matter or none, and the ranges hold both.');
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

describe('the words about what the search knows (#146)', () => {
  const known = (selected: [number, number, number], leftOut: [number, number, number], k: number, missed: boolean, range?: [number, number]): ScopeMeasurement => {
    const m = measurement(selected, leftOut);
    return { ...m, leftOut: { ...m.leftOut, known: k, missed, ...(range ? { low: range[0], high: range[1] } : {}) } };
  };

  it('says that the subject is rare when the sample held none and the search found some', () => {
    const m = known([74, 74, 2], [5500, 1200, 0], 6, false, [6, 12]);
    expect(rareSentence(m)).toBe('This subject is rare: the random sample of the left-out posts held none of it, and only the search found these 6. The estimate can’t say exactly how many there are.');
    expect(numbersSentence(m)).toBe('At least 6 posts that matter were left out (between 6 and 12); the selection has 2.');
    expect(resultSentence(m)).not.toContain('Jev found no post');
  });

  it('doesn’t call a subject rare where no left-out post of the sample got an answer', () => {
    expect(rareSentence(known([74, 74, 2], [5500, 0, 0], 6, false, [6, 5500]))).toBeNull();
  });

  it('leads with “at least” when the sample was shown to be too low', () => {
    const m = known([74, 74, 2], [5500, 1200, 1], 40, true, [40, 62]);
    expect(numbersSentence(m)).toMatch(/^At least 40 posts that matter were left out \(between 40 and 62\)/);
    expect(rareSentence(m)).toBe('The random sample of the left-out posts held only 1 of them, so the estimate is too low: the search found more than it allows for.');
  });

  it('keeps the usual words where the search adds nothing', () => {
    const m = known([360, 300, 180], [5000, 1200, 50], 30, false);
    expect(rareSentence(m)).toBeNull();
    expect(numbersSentence(m)).toContain('About 208 posts that matter were left out');
  });
});
