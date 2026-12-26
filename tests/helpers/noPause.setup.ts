/**
 * Loaded before every test file: the pause after each channel, which protects against Telegram's limits,
 * takes no time here. pause.api.test.ts holds that the app really waits.
 */
import { vi } from 'vitest';

vi.mock('../../src/server/util.js', async (original) => ({
  ...(await original<typeof import('../../src/server/util.js')>()),
  sleep: () => new Promise((resolve) => setImmediate(resolve)),
}));
