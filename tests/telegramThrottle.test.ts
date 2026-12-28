import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeTelegram, type FakeTelegram } from './helpers/fake-comments-telegram.js';
import { logInToFake } from './helpers/fakeLogin.js';

/**
 * Two jobs can ask Telegram at once: the limiter hands out the times one after the other (#119).
 * And the app alone waits, for a pause and for an answer (#139).
 */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-throttle-'));
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  JSON.stringify({
    storage: { dbPath: path.join(tmp, 'db.sqlite'), sessionPath: path.join(tmp, 'telegram.session') },
    telegram: { maxRequestsPerSecond: 20 },
  }),
);
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("the limiter of Telegram's calls", () => {
  it('spaces calls that were made at the same moment', async () => {
    const { tgCall } = await import('../src/server/telegram.js');
    const at: number[] = [];
    await Promise.all(Array.from({ length: 5 }, () => tgCall(async () => at.push(Date.now()))));
    const gaps = at.slice(1).map((time, i) => time - at[i]!);
    // 50 ms apart at 20 a second; the timers may fire a millisecond or two early.
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(45);
  });
});

describe('a pause that Telegram asks for, and an answer that never comes', () => {
  const tooLong = (seconds: number) =>
    `Telegram asked us to slow down for ${seconds}s (limit 120s). Lower the crawl size or raise telegram.floodWaitMaxSeconds in config.yaml.`;

  // The fake stands where the library's connection stands, so the app's client and its options are real.
  let fake: FakeTelegram;
  let uninstall: () => void;
  let hours = 0;
  beforeAll(async () => logInToFake());
  beforeEach(() => {
    // An hour on for each test: the limiter remembers when it last asked.
    vi.useFakeTimers({ now: Date.now() + ++hours * 3_600_000 });
    fake = createFakeTelegram();
    uninstall = fake.install();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    uninstall();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const lines = () => vi.mocked(console.warn).mock.calls.map((c) => c.join(' '));
  /** How a call ended, once it has; `undefined` while it is under way. */
  function watched(call: Promise<unknown>) {
    const state: { end?: unknown } = {};
    call.then((value) => (state.end = { value }), (error) => (state.end = { error }));
    return state;
  }
  async function search() {
    const { searchChannels } = await import('../src/server/telegram.js');
    return watched(searchChannels('tide'));
  }

  it.each([20, 45, 90])('is waited out when it takes %i seconds, with one line', async (seconds) => {
    fake.failRequest(1, `FLOOD_WAIT_${seconds}`);
    const call = await search();
    await vi.advanceTimersByTimeAsync((seconds - 1) * 1000);
    expect(fake.requests()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(call.end).toEqual({ value: [] });
    expect(fake.requests()).toHaveLength(2);
    expect(lines()).toEqual([`[telegram] FLOOD_WAIT ${seconds}s — waiting`]);
  });

  it('is refused at once when it is longer than the setting, with one line', async () => {
    fake.failRequest(1, 'FLOOD_WAIT_200');
    const call = await search();
    await vi.advanceTimersByTimeAsync(1000);
    expect(call.end).toMatchObject({ error: { name: 'TelegramError', code: 'FLOOD_WAIT', message: tooLong(200) } });
    expect(lines()).toEqual(['[telegram] FLOOD_WAIT 200s — not waiting']);
  });

  it("ends with the app's own error when the fourth attempt meets one too", async () => {
    for (const request of [1, 2, 3, 4]) fake.failRequest(request, 'FLOOD_WAIT_90');
    const call = await search();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(call.end).toMatchObject({ error: { name: 'TelegramError', code: 'FLOOD_WAIT', message: tooLong(90) } });
    expect(fake.requests()).toHaveLength(4);
    const waiting = '[telegram] FLOOD_WAIT 90s — waiting';
    expect(lines()).toEqual([waiting, waiting, waiting, '[telegram] FLOOD_WAIT 90s — not waiting']);
  });

  it.each(['a request', 'a request for comments'])('ends %s without an answer after 30 seconds', async (request) => {
    const { getReplies, resolveChannel, tgCall } = await import('../src/server/telegram.js');
    let ask = () => tgCall(() => new Promise(() => {}));
    if (request === 'a request for comments') {
      fake.addChannel({ username: 'harbour', tgId: '100', title: 'Harbour' });
      fake.beforeRequest(() => new Promise(() => {}));
      const found = resolveChannel('harbour');
      await vi.advanceTimersByTimeAsync(1000);
      const channel = await found;
      ask = () => getReplies(channel, 7, { offsetId: 0, addOffset: 0, limit: 100 }) as Promise<never>;
    }
    const call = watched(ask());
    await vi.advanceTimersByTimeAsync(29_900);
    expect(call.end).toBeUndefined();
    await vi.advanceTimersByTimeAsync(200);
    expect(call.end).toMatchObject({ error: { code: 'TIMEOUT' } });
  });
});
