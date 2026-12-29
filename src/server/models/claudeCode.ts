// The one way Digestgram calls Claude Code, the `claude` program that its user installed and logged in to.
// What happened comes back as plain data: llm.ts is not imported here, so that it can import this file.

import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

/** The oldest version that was tried. */
export const OLDEST = [2, 1, 345] as const;
/** For `--version` and `auth status`, which ask nothing of anybody. */
const COMMAND_TIMEOUT_MS = 15_000;
/** How long a program may take to end after SIGTERM. */
const KILL_AFTER_MS = 5_000;

/**
 * The variables of the app's environment that the program gets. An allow-list, because `.env` is loaded into
 * the app's own environment: keys, addresses and logins in it can redirect or bill a request.
 */
const PASSED_ON = new Set([
  'PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'LANG', 'TZ',
  'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'ALL_PROXY', 'NODE_EXTRA_CA_CERTS',
  'CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_OAUTH_TOKEN',
  // Windows
  'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'HOMEDRIVE',
  'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA', 'PROGRAMFILES',
]);
const PASSED_ON_PREFIXES = ['LC_', 'XDG_', 'SSL_CERT_'];

function environment(): NodeJS.ProcessEnv {
  const passed = Object.entries(process.env).filter(([name]) => {
    const upper = name.toUpperCase();
    return PASSED_ON.has(upper) || PASSED_ON_PREFIXES.some((prefix) => upper.startsWith(prefix));
  });
  return {
    ...Object.fromEntries(passed),
    // The app repeats by itself.
    CLAUDE_CODE_MAX_RETRIES: '0',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
  };
}

interface Ended {
  /** Null when a signal ended it. */
  code: number | null;
  stdout: string;
  stderr: string;
  /** Why it did not run to its own end. */
  cut: 'not-installed' | 'not-started' | 'timeout' | 'stopped' | null;
}

/**
 * Runs `claude` in an empty folder, in a process group of its own, so that Ctrl-C reaches the app first and
 * ending the program ends what it started. `stop` is asked about every line and ends the program when it says so.
 */
async function runProgram(args: string[], input: string, timeoutMs: number, stop?: (line: string) => boolean): Promise<Ended> {
  // The folder's path reaches the model, so it says nothing about the user or the project.
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'claude-'));
  try {
    return await new Promise<Ended>((resolve) => {
      const child = spawn('claude', args, { cwd, env: environment(), detached: true, windowsHide: true });
      let stdout = '';
      let stderr = '';
      let cut: Ended['cut'] = null;
      let kill: NodeJS.Timeout | undefined;
      let unread = 0;

      const signal = (name: NodeJS.Signals) => {
        try {
          if (process.platform === 'win32' || child.pid === undefined) child.kill(name);
          else process.kill(-child.pid, name);
        } catch {
          // Gone already.
        }
      };
      const end = (why: Ended['cut']) => {
        if (cut) return;
        cut = why;
        signal('SIGTERM');
        kill = setTimeout(() => signal('SIGKILL'), KILL_AFTER_MS);
      };
      const limit = setTimeout(() => end('timeout'), timeoutMs);

      child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        stdout += chunk;
        for (let next = stdout.indexOf('\n', unread); next >= 0; next = stdout.indexOf('\n', unread)) {
          if (stop?.(stdout.slice(unread, next))) end('stopped');
          unread = next + 1;
        }
      });
      child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
      // A program that ends without reading its input breaks the pipe; how it ended says what happened.
      child.stdin.on('error', () => {});
      child.stdin.end(input);

      child.on('error', (err: NodeJS.ErrnoException) => (cut = err.code === 'ENOENT' ? 'not-installed' : 'not-started'));
      child.on('close', (code) => {
        clearTimeout(limit);
        clearTimeout(kill);
        // What it started can ignore SIGTERM and outlive it.
        if (kill) signal('SIGKILL');
        resolve({ code, stdout, stderr, cut });
      });
    });
  } finally {
    await fs.rm(cwd, { recursive: true, force: true });
  }
}

const unknownOption = (ended: Ended) => ended.code !== 0 && ended.stderr.includes('error: unknown option');

function json(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The events of the program that are read here. Everything else in them is left alone. */
const initEvent = z.object({ type: z.literal('system'), subtype: z.literal('init'), apiKeySource: z.string() });
const resultEvent = z.object({
  type: z.literal('result'),
  is_error: z.boolean(),
  result: z.string().optional(),
  api_error: z.string().nullish(),
  api_error_status: z.number().nullish(),
});

/** Why a request has no answer. Never the program's own words, which can hold a token. */
export type ClaudeFailure = 'not-installed' | 'unknown-option' | 'paid-login' | 'not-logged-in' | 'refused' | 'timeout' | 'failed';

export type ClaudeReply = { ok: true; text: string } | { ok: false; failure: ClaudeFailure };

export interface ClaudeRequest {
  system: string;
  prompt: string;
  model: string;
  timeoutMs: number;
}

function failureOf(result: z.infer<typeof resultEvent> | undefined, ended: Ended): ClaudeFailure {
  if (ended.cut === 'not-installed' || ended.cut === 'timeout') return ended.cut;
  if (unknownOption(ended)) return 'unknown-option';
  if (result?.api_error === 'no_credential') return 'not-logged-in';
  if (result?.api_error_status === 401) return 'refused';
  return 'failed';
}

/** One request, without tools, settings or a saved session. */
export async function askClaudeCode({ system, prompt, model, timeoutMs }: ClaudeRequest): Promise<ClaudeReply> {
  const args = [
    '-p', '--tools', '', '--system-prompt', system, '--restricted', '--strict-mcp-config', '--disable-slash-commands',
    '--no-session-persistence', '--effort', 'low', '--model', model, '--output-format', 'stream-json', '--verbose',
  ];
  let keySource: string | undefined;
  let result: z.infer<typeof resultEvent> | undefined;
  const ended = await runProgram(args, prompt, timeoutMs, (line) => {
    const event = json(line);
    keySource = initEvent.safeParse(event).data?.apiKeySource ?? keySource;
    result = resultEvent.safeParse(event).data ?? result;
    // Any key is paid for in dollars, so such a program is ended before it asks.
    return keySource !== undefined && keySource !== 'none';
  });
  if (ended.cut === 'stopped') return { ok: false, failure: 'paid-login' };
  if (!ended.cut && keySource === 'none' && result && !result.is_error) return { ok: true, text: result.result ?? '' };
  return { ok: false, failure: failureOf(result, ended) };
}

const authStatus = z.object({ loggedIn: z.boolean(), subscriptionType: z.string().optional() });

export type ClaudeInstall =
  | { found: 'not-installed' | 'outdated' | 'broken' | 'logged-out' }
  /** `plan` is null with a token, where Claude Code doesn't say it. */
  | { found: 'logged-in'; plan: string | null };

const isOld = (version: number[]) => {
  const first = OLDEST.findIndex((part, i) => version[i] !== part);
  return first >= 0 && (version[first] as number) < (OLDEST[first] as number);
};

/** What `claude --version` and `claude auth status` say, without asking a model. */
export async function claudeCodeInstall(): Promise<ClaudeInstall> {
  const version = await runProgram(['--version'], '', COMMAND_TIMEOUT_MS);
  if (version.cut === 'not-installed') return { found: 'not-installed' };
  const numbers = /^(\d+)\.(\d+)\.(\d+)/.exec(version.stdout)?.slice(1).map(Number);
  if (version.code !== 0 || !numbers) return { found: 'broken' };
  if (isOld(numbers)) return { found: 'outdated' };

  // Ends with exit 1 when nobody is logged in, and still prints its JSON.
  const auth = await runProgram(['auth', 'status'], '', COMMAND_TIMEOUT_MS);
  const status = authStatus.safeParse(json(auth.stdout)).data;
  if (!status) return { found: unknownOption(auth) ? 'outdated' : 'broken' };
  if (!status.loggedIn) return { found: 'logged-out' };
  return { found: 'logged-in', plan: status.subscriptionType ?? null };
}
