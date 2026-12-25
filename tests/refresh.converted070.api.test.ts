import { describe, it } from 'vitest';
import { converted, refreshEveryCollection } from './helpers/refreshConverted.js';
import { FROZEN_070_SQL } from './helpers/frozenDb.js';
import './helpers/refreshApp.js';

/** A collection converted from the last release, with its questions and comments, can be refreshed (#161). */

converted(FROZEN_070_SQL);

describe('refreshing a converted collection', () => {
  it('of 0.7.0', { timeout: 30_000 }, async () => {
    await refreshEveryCollection();
  });
});
