import { describe, expect, it } from 'vitest';
import { converted, refreshEveryCollection } from './helpers/refreshConverted.js';
import './helpers/refreshApp.js';

/** A collection converted from the oldest release can be refreshed, and what it didn't record is named (#161). */

converted();

describe('refreshing a converted collection', () => {
  it('of 0.3.1', { timeout: 30_000 }, async () => {
    const { assumed } = await refreshEveryCollection();
    expect(assumed).toBeGreaterThan(0);
  });
});
