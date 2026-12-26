import { expect } from 'vitest';

/**
 * Tries again while the longest block is at or over the limit, and passes at the first try under it:
 * a machine that is held up itself is slow once, slow code is slow every time (#97).
 * `attempt` gets the number of the try, from 1. It measures, logs and checks its own work, so work
 * that fails or counts wrongly is red at once and isn't tried again.
 */
export async function expectShortBlock(limitMs: number, tries: number, attempt: (n: number) => Promise<number>): Promise<void> {
  const blocks: number[] = [];
  do blocks.push(await attempt(blocks.length + 1));
  while (blocks.at(-1)! >= limitMs && blocks.length < tries);
  expect(blocks.at(-1), `the longest block of each try: ${blocks.map(Math.round).join(', ')} ms`).toBeLessThan(limitMs);
}
