import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import { describe, expect, it } from 'vitest';
import { takeAttempts } from './helpers/onlyThisMachine.mjs';
import { nodeArgs } from './helpers/serverProcess.js';

/** No test reaches another machine (the guard is in helpers/onlyThisMachine.mjs). The addresses here belong to nobody. */

const NOBODY = '192.0.2.1';
const tried = (host: string) => `A test tried to connect to ${host}. Tests reach only this machine: bring a fake.`;
const errorOf = (socket: NodeJS.EventEmitter) => new Promise<Error>((resolve) => socket.once('error', resolve));

describe('a connection to another machine', () => {
  it('is refused and written down, whatever opens it', async () => {
    await expect(fetch('https://example.com/')).rejects.toThrow('fetch failed');
    expect(takeAttempts()).toEqual([tried('example.com')]);
    expect((await errorOf(http.get(`http://${NOBODY}/`))).message).toBe(tried(NOBODY));
    expect((await errorOf(net.connect(443, NOBODY))).message).toBe(tried(NOBODY));
    expect((await errorOf(new net.Socket().connect({ port: 443, host: NOBODY }))).message).toBe(tried(NOBODY));
    expect((await errorOf(tls.connect({ port: 443, host: NOBODY }))).message).toBe(tried(NOBODY));
    expect(takeAttempts()).toEqual(Array(4).fill(tried(NOBODY)));
  });

  const code = `fetch('http://${NOBODY}/').catch((err) => console.log(err.cause.message))`;
  it('is refused in a started process, also in one with an environment of its own', async () => {
    for (const options of [{}, { env: { PATH: process.env.PATH } }]) {
      const { stdout, stderr } = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', ...options });
      expect([stdout.trim(), stderr.trim()]).toEqual([tried(NOBODY), tried(NOBODY)]);
      const child = spawn(process.execPath, ['-e', code], options);
      await new Promise((resolve) => child.once('close', resolve));
      expect(takeAttempts()).toEqual(Array(2).fill(tried(NOBODY)));
    }
  });

  it('is refused in the command line that starts the real program', () => {
    const args = nodeArgs('src/server/main.ts');
    const { stdout } = spawnSync(process.execPath, [...args.slice(0, -1), '-e', code], { encoding: 'utf8', env: { PATH: process.env.PATH } });
    expect(stdout.trim()).toBe(tried(NOBODY));
    expect(takeAttempts()).toEqual([tried(NOBODY)]);
  });
});

it('a connection to this machine is opened', async () => {
  const server = http.createServer((_req, res) => res.end('here'));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as net.AddressInfo;
  for (const host of ['127.0.0.1', 'localhost']) expect(await (await fetch(`http://${host}:${port}/`)).text()).toBe('here');
  server.close();
  expect(takeAttempts()).toEqual([]);
});
