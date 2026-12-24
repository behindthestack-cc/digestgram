import type { ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** What the tests share that start the real server as a process. Each has a setup and a wait of its own. */

const root = process.cwd();

/** The command line that runs a TypeScript file of the repo from any directory, after the named helpers. */
export function nodeArgs(script: string, preloads: string[] = []): string[] {
  const tsx = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
  const helpers = preloads.map((name) => pathToFileURL(path.join(root, 'tests', 'helpers', name)).href);
  return [...[tsx, ...helpers].flatMap((url) => ['--import', url]), path.join(root, script)];
}

/** Send the signal, unless the process has ended, and wait until it is gone. */
export function stopProcess(child: ChildProcess, signal: NodeJS.Signals = 'SIGKILL'): Promise<unknown> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  const gone = new Promise((resolve) => child.once('exit', resolve));
  child.kill(signal);
  return gone;
}

export const freePort = () =>
  new Promise<number>((resolve) => {
    const server = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });
