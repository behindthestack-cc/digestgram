import { vi } from 'vitest';

/** The gateway waits seconds before it asks again. With this it doesn't; the time limits of requests stay. `vi.unstubAllGlobals()` ends it. */
export function noWaiting(): void {
  const real = globalThis.setTimeout;
  vi.stubGlobal('setTimeout', (fn: () => void, ms = 0) => real(fn, ms < 10_000 ? 0 : ms));
}
