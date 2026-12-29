/**
 * Refuses every connection that doesn't go to this machine, in the process that loads it and in every
 * Node process started from there, and writes each attempt down. A test that forgets a fake would
 * otherwise reach the real OpenRouter or Telegram, and the app takes a failed request for a normal
 * event, so nobody would notice. onlyThisMachine.setup.ts loads it for all tests and fails those that tried.
 *
 * Every TCP connection of Node (fetch, http, tls, Telegram's library) is opened by `Socket.connect`, so
 * that is the one place to stand, before a name is looked up. A worker thread has a `Socket` of its own and isn't
 * covered; no test starts one.
 *
 * A real `claude` is not started either: it is no Node program, so the guard isn't in it, and a developer's is logged
 * in. It counts as not installed, because tests that ask every route also ask for its state.
 *
 * Plain JavaScript, because started processes load it: a TypeScript file would make Node print a
 * warning there, and tests compare what the program prints.
 */
import childProcess from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

/** The file the attempts are written to; a started process gets the one of the test that started it. */
const LOG = 'TEST_OUTSIDE_ATTEMPTS';
const isStarted = process.env[LOG] !== undefined;
const log = (process.env[LOG] ??= path.join(os.tmpdir(), `digestgram-outside-${process.pid}-${Date.now()}.txt`));

/** Names under `.invalid` belong to nobody and never will (RFC 6761), so a test may ask for one. */
const isHere = (host) => /^(localhost|127(\.\d+){3}|::1|::ffff:127(\.\d+){3})$/i.test(host) || host.endsWith('.invalid');

/** Where `connect` was asked to go: its arguments as given, or in the array that Node itself passes. */
function hostOf(args) {
  const [first, second] = Array.isArray(args[0]) ? args[0] : args;
  if (first && typeof first === 'object') return first.path ? 'localhost' : (first.host ?? 'localhost');
  return typeof second === 'string' ? second : 'localhost';
}

const { connect } = net.Socket.prototype;
net.Socket.prototype.connect = function (...args) {
  const host = hostOf(args);
  if (isHere(host)) return connect.apply(this, args);
  const what = `A test tried to connect to ${host}. Tests reach only this machine: bring a fake.`;
  fs.appendFileSync(log, `${what}\n`);
  if (isStarted) console.error(what);
  return this.destroy(new Error(what));
};

/** How the folder of a stand-in for `claude` begins (claudeStandIn.ts). */
export const CLAUDE_STAND_IN = 'claude-stand-in-';

/** The program to start: a `claude` that is no stand-in becomes one that doesn't exist. */
function allowed(program, env) {
  if (typeof program !== 'string' || path.basename(program) !== 'claude') return program;
  const folder =
    program === 'claude' ? env.PATH?.split(path.delimiter).find((f) => fs.existsSync(path.join(f, program))) : path.dirname(program);
  return folder && path.basename(folder).startsWith(CLAUDE_STAND_IN) ? program : '/not/in/tests/claude';
}

// Every started process loads the guard too, also one with an environment of its own.
const guard = `--import=${import.meta.url}`;
const withGuard = (options = '') => (options.includes(guard) ? options : `${options} ${guard}`.trim());
process.env.NODE_OPTIONS = withGuard(process.env.NODE_OPTIONS);
const guarded = (start) => (program, ...args) =>
  start(allowed(program, args.find((arg) => arg?.env)?.env ?? process.env), ...args.map((arg) => (arg?.env ? { ...arg, env: { ...arg.env, NODE_OPTIONS: withGuard(arg.env.NODE_OPTIONS), [LOG]: log } } : arg)));
for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
  const start = childProcess[name];
  childProcess[name] = guarded(start);
  // `exec` and `execFile` bring their own way of being a promise.
  if (start[promisify.custom]) childProcess[name][promisify.custom] = guarded(start[promisify.custom]);
}
syncBuiltinESMExports();

/** The attempts since the last call, each in a line of its own. */
export function takeAttempts() {
  if (!fs.existsSync(log)) return [];
  const lines = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean);
  fs.rmSync(log);
  return lines;
}
