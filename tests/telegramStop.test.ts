import fs from 'node:fs';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, it, vi } from 'vitest';
import { logInToFake } from './helpers/fakeLogin.js';

/**
 * What Telegram's own library does about its connection once the server is stopping (#284), with a server
 * of this process in Telegram's place that never answers. interrupted.test.ts puts an invented client there.
 */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-telegram-stop-'));
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(process.env.CONFIG_PATH, JSON.stringify({ storage: { dbPath: path.join(tmp, 'db.sqlite'), sessionPath: path.join(tmp, 'telegram.session') } }));

const sockets: net.Socket[] = [];
let bytes = 0;
const telegram = net.createServer((socket) => {
  sockets.push(socket);
  socket.on('data', (data) => (bytes += data.length)).on('error', () => {});
});
const { connect } = net.Socket.prototype;
afterAll(() => {
  net.Socket.prototype.connect = connect;
  sockets.forEach((socket) => socket.destroy());
  telegram.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

it.each([
  ['was still being made', true],
  // The library makes a new one by itself, a second later.
  ['had just broken', false],
])('nothing more goes to Telegram after a stop when its connection %s', async (_name, slow) => {
  vi.resetModules(); // a server that is stopping stays so
  const port = await new Promise<number>((resolve) => {
    if (telegram.listening) resolve((telegram.address() as AddressInfo).port);
    else telegram.listen(0, '127.0.0.1', () => resolve((telegram.address() as AddressInfo).port));
  });
  let connecting = false;
  let letThrough = () => {};
  net.Socket.prototype.connect = function (this: net.Socket, ...args: any[]) {
    // The library's own port, which a test can't listen on.
    if (args[0] === 80) args[0] = port;
    connecting = true;
    if (!slow) return Reflect.apply(connect, this, args);
    letThrough = () => Reflect.apply(connect, this, args);
    return this;
  } as typeof connect;

  await logInToFake();
  const { searchChannels, disconnect } = await import('../src/server/telegram.js');
  const { stopServer } = await import('../src/server/stop.js');
  bytes = 0;
  searchChannels('harbour').catch(() => {});
  await vi.waitFor(() => expect(slow ? connecting : bytes).toBeTruthy());
  if (!slow) {
    sockets.at(-1)!.destroy();
    await new Promise((resolve) => setTimeout(resolve, 200)); // the library notices
  }
  stopServer();
  await disconnect();
  const before = bytes;
  letThrough();
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(bytes).toBe(before);
});
