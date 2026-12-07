import { describe, expect, it } from 'vitest';
import { GLOBAL_INFO, WINDOW_OPTIONS, windowOptionsFor } from '../src/client/settingsCopy.js';

describe('windowOptionsFor', () => {
  it('is the shared list when the window is in it', () => {
    expect(windowOptionsFor(168)).toEqual(WINDOW_OPTIONS);
  });

  it('adds an out-of-list window as hours, after the shared list', () => {
    expect(windowOptionsFor(720)).toEqual([...WINDOW_OPTIONS, { hours: 720, label: '720 hours' }]);
  });
});

describe('the Settings page copy', () => {
  it('describes the planner effort as the lookup, the interview rounds and the summary', () => {
    const text = GLOBAL_INFO.plannerReasoningEffort;
    expect(text).toMatch(/lookup/i);
    expect(text).toMatch(/interview rounds/i);
    expect(text).toMatch(/summary/i);
    expect(text).not.toMatch(/two planner steps|questions and the brief/i);
  });
});
