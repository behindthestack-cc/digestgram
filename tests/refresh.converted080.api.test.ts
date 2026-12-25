import { describe, it } from 'vitest';
import { converted, refreshEveryCollection } from './helpers/refreshConverted.js';
import { FROZEN_080_SQL } from './helpers/frozenDb.js';
import './helpers/refreshApp.js';

/** A collection converted from release 0.8.0, with its scope checks, can be refreshed (#161). */

converted(FROZEN_080_SQL);

describe('refreshing a converted collection', () => {
  it('of 0.8.0', { timeout: 30_000 }, async () => {
    await refreshEveryCollection();
  });
});
