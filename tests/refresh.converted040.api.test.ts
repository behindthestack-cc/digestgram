import { describe, it } from 'vitest';
import { converted, refreshEveryCollection } from './helpers/refreshConverted.js';
import { FROZEN_040_SQL } from './helpers/frozenDb.js';
import './helpers/refreshApp.js';

/** A collection converted from release 0.4.0 can be refreshed (#161). */

converted(FROZEN_040_SQL);

describe('refreshing a converted collection', () => {
  it('of 0.4.0', { timeout: 30_000 }, async () => {
    await refreshEveryCollection();
  });
});
