import { expect, it, vi } from 'vitest';
import { asks, refresh, tg, walked } from './helpers/refreshApp.js';
import { appOf } from './helpers/appOf.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerRefresh);
});

// Here the app waits as it does when it runs; in all other tests the pause takes no time (noPause.setup.ts).
vi.unmock('../src/server/util.js');

/** The milliseconds between the readings of two channels while `job` runs. */
async function between(job: () => Promise<unknown>) {
  const fetchPosts = vi.mocked(tg.fetchPosts);
  const read = fetchPosts.getMockImplementation()!;
  const at: number[] = [];
  fetchPosts.mockImplementation((...args) => (at.push(performance.now()), read(...args)));
  await job();
  fetchPosts.mockImplementation(read);
  expect(at).toHaveLength(2);
  return at[1]! - at[0]!;
}

// A timer may end a moment early.
it('waits 250 ms after each channel, in a walk and when it reads the same channels again', async () => {
  let first!: Awaited<ReturnType<typeof walked>>;
  expect(await between(async () => (first = await walked()))).toBeGreaterThan(245);
  expect(await between(() => refresh(first.collectionId, { channels: 'same' }))).toBeGreaterThan(245);
});
