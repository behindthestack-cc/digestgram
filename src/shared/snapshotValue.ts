// Reading a value of a snapshot, whichever way it is known.

import type { Value } from '../server/snapshot.js';

/** The value, whether it was recorded or reconstructed; undefined when nobody knows it. */
export const valueOf = <T>(v: Value<T> | undefined): T | undefined =>
  v?.origin === 'recorded' ? v.recorded : v?.origin === 'reconstructed' ? v.reconstructed : undefined;
