import { describe, expect, it } from 'vitest';
import { WINDOW_OPTIONS, windowOptionsFor } from '../src/client/settingsCopy.js';

describe('windowOptionsFor', () => {
  it('is the shared list when the window is in it', () => {
    expect(windowOptionsFor(168)).toEqual(WINDOW_OPTIONS);
  });

  it('adds an out-of-list window as hours, after the shared list', () => {
    expect(windowOptionsFor(720)).toEqual([...WINDOW_OPTIONS, { hours: 720, label: '720 hours' }]);
  });
});
