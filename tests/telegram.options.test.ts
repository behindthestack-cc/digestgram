import { describe, expect, it } from 'vitest';
import { telegramClientOptions } from '../src/server/telegram.js';
import { appVersion } from '../src/server/version.js';

describe('Telegram client options', () => {
  it("reports the app's version and keeps the device model", () => {
    const opts = telegramClientOptions();
    expect(opts.appVersion).toBe(appVersion());
    expect(opts.deviceModel).toBe('Digestgram');
  });
});
