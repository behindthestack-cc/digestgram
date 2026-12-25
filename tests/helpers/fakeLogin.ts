/**
 * A login for the fake Telegram of the comments: invented credentials and a session file, as a
 * finished setup leaves them. Call it after CONFIG_PATH is set.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
/* eslint-disable @typescript-eslint/no-explicit-any */

export async function logInToFake(): Promise<void> {
  const { StringSession } = require('telegram/sessions') as any;
  const { AuthKey } = require('telegram/crypto/AuthKey') as any;
  const { getConfig, absolutePath } = await import('../../src/server/config.js');
  const { setSetting } = await import('../../src/server/db.js');
  const { setSecret } = await import('../../src/server/secrets.js');

  const session = new StringSession('');
  session.setDC(2, '127.0.0.1', 443);
  const key = new AuthKey();
  await key.setKey(Buffer.alloc(256, 7));
  session.setAuthKey(key);
  const file = absolutePath(getConfig().storage.sessionPath);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, session.save(), { mode: 0o600 });
  setSetting('telegram.loggedIn', '1');
  setSecret('telegram.apiId', '12345');
  setSecret('telegram.apiHash', 'f'.repeat(32));
}
