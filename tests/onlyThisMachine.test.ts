import { exec, execFile, execFileSync, execSync, fork, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { promisify } from 'node:util';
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

  it('is refused in one with an environment of its own, whatever starts it', async () => {
    const script = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-outside-')), 'tries.mjs');
    fs.writeFileSync(script, code);
    const line = `"${process.execPath}" "${script}"`;
    const options = { env: { PATH: process.env.PATH }, encoding: 'utf8', stdio: 'pipe' } as const;
    const ended = (child: NodeJS.EventEmitter) => new Promise((resolve) => child.once('close', resolve));
    const starts: Record<string, () => unknown> = {
      exec: () => ended(exec(line, options)),
      'exec as a promise': () => promisify(exec)(line, options),
      execSync: () => execSync(line, options),
      execFile: () => ended(execFile(process.execPath, [script], options)),
      'execFile as a promise': () => promisify(execFile)(process.execPath, [script], options),
      execFileSync: () => execFileSync(process.execPath, [script], options),
      fork: () => ended(fork(script, [], { env: options.env, silent: true })),
    };
    for (const [name, start] of Object.entries(starts)) {
      await start();
      expect(takeAttempts(), name).toEqual([tried(NOBODY)]);
    }
    fs.rmSync(path.dirname(script), { recursive: true });
  });

  it('is refused in the command line that starts the real program', () => {
    const args = nodeArgs('src/server/main.ts');
    const { stdout } = spawnSync(process.execPath, [...args.slice(0, -1), '-e', code], { encoding: 'utf8', env: { PATH: process.env.PATH } });
    expect(stdout.trim()).toBe(tried(NOBODY));
    expect(takeAttempts()).toEqual([tried(NOBODY)]);
  });
});

it('a real `claude` is not started, as if it were not installed, also from a started process', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-claude-'));
  fs.writeFileSync(path.join(folder, 'claude'), '#!/bin/sh\necho started\n', { mode: 0o755 });
  const env = { PATH: folder };
  const start = "const { error, stdout } = require('node:child_process').spawnSync('claude'); console.log(error?.code, String(stdout))";

  expect(spawnSync('claude', { env }).error).toMatchObject({ code: 'ENOENT' });
  expect(spawnSync(path.join(folder, 'claude')).error).toMatchObject({ code: 'ENOENT' });
  expect(spawnSync(process.execPath, ['-e', start], { env, encoding: 'utf8' }).stdout).toMatch(/^ENOENT /);
  fs.rmSync(folder, { recursive: true });
});

it('a connection to this machine is opened', async () => {
  const server = http.createServer((_req, res) => res.end('here'));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as net.AddressInfo;
  for (const host of ['127.0.0.1', 'localhost']) expect(await (await fetch(`http://${host}:${port}/`)).text()).toBe('here');
  server.close();
  expect(takeAttempts()).toEqual([]);
});
