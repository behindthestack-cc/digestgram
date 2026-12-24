import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

/** Two jobs can ask Telegram at once: the limiter hands out the times one after the other (#119). */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-throttle-'));
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(process.env.CONFIG_PATH, JSON.stringify({ telegram: { maxRequestsPerSecond: 20 } }));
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
