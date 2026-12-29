import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { askClaudeCode } from '../src/server/models/claudeCode.js';
import { claudeStandIn } from './helpers/claudeStandIn.js';

/** How one request runs Claude Code (#175), with a stand-in in its place. */

const claude = claudeStandIn();
afterAll(() => claude.remove());
beforeEach(() => claude.play({}));

const ask = (timeoutMs = 30_000) =>
  askClaudeCode({ system: 'You are a test.', prompt: 'Say ok.', model: 'claude-haiku-5-5', timeoutMs });

const running = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe('a request to Claude Code', () => {
  it('starts it with exactly these arguments and variables, the prompt on stdin, in an empty folder of its own', async () => {
    const temporary = fs.realpathSync(os.tmpdir());
    const passedOn = {
      PATH: claude.folder,
      HOME: '/home/someone',
      USER: 'someone',
      TMPDIR: temporary,
      LANG: 'en_US.UTF-8',
      LC_ALL: 'C',
      XDG_CONFIG_HOME: '/home/someone/.config',
      https_proxy: 'http://127.0.0.1:1',
      SSL_CERT_FILE: '/etc/cert.pem',
      CLAUDE_CONFIG_DIR: '/home/someone/.claude',
      CLAUDE_CODE_OAUTH_TOKEN: 'made-up-token',
    };
    const kept = { ...process.env };
    const clear = () => Object.keys(process.env).forEach((name) => delete process.env[name]);
    clear();
    Object.assign(process.env, passedOn, {
      OPENROUTER_API_KEY: 'sk-or-made-up',
      ANTHROPIC_API_KEY: 'sk-ant-made-up',
      ANTHROPIC_BASE_URL: 'http://127.0.0.1:2',
      TELEGRAM_API_HASH: 'made-up',
      TELEGRAM_PHONE: '+10000000000',
      CLAUDE_CODE_USE_BEDROCK: '1',
      // What tests/helpers/onlyThisMachine.mjs adds to every program a test starts.
      NODE_OPTIONS: kept.NODE_OPTIONS,
      TEST_OUTSIDE_ATTEMPTS: kept.TEST_OUTSIDE_ATTEMPTS,
    });
    let reply;
    try {
      reply = await ask();
    } finally {
      clear();
      Object.assign(process.env, kept);
    }

    expect(reply).toEqual({ ok: true, text: 'ok', usage: { inputTokens: 688, outputTokens: 4, thinkingTokens: 0 }, allowance: { weekUsed: 0.42, weekResetsAt: 1900000000, paidExtra: false } });
    const [call] = claude.asked();
    expect(call!.args).toEqual([
      '-p', '--tools', '', '--system-prompt-file', call!.systemFile, '--restricted', '--strict-mcp-config',
      '--disable-slash-commands', '--no-session-persistence', '--effort', 'low', '--model', 'claude-haiku-5-5',
      '--output-format', 'stream-json', '--verbose',
    ]);
    const env = { ...call!.env };
    delete env.NODE_OPTIONS;
    delete env.TEST_OUTSIDE_ATTEMPTS;
    expect(env).toEqual({
      ...passedOn,
      CLAUDE_CODE_MAX_RETRIES: '0',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      DISABLE_AUTOUPDATER: '1',
    });
    expect(call!.stdin).toBe('Say ok.');
    expect(call!.files).toEqual([]);
    // Neither path says anything about the user or the project.
    const own = path.dirname(call!.systemFile);
    expect(path.dirname(own)).toBe(temporary);
    expect(path.basename(own)).toMatch(/^claude-[A-Za-z0-9]{6}$/);
    expect([call!.systemFile, call!.cwd]).toEqual([path.join(own, 'system.txt'), path.join(own, 'empty')]);
    expect(call!.system).toBe('You are a test.');
    expect(call!.rights).toEqual(['700', '600']);
    expect(fs.existsSync(own)).toBe(false);
  });

  it('hands over a system prompt of 140,000 characters whole, and apart from the prompt', async () => {
    const system = 'Rule. '.repeat(24_000).slice(0, 140_000);

    expect(await askClaudeCode({ system, prompt: 'Say ok.', model: 'claude-haiku-5-5', timeoutMs: 30_000 })).toMatchObject({ ok: true });
    const [call] = claude.asked();
    expect(call!.system === system).toBe(true);
    expect(call!.stdin).toBe('Say ok.');
  });

  it('is a failure and no error where the file with the system prompt can’t be written', async () => {
    const kept = process.env.TMPDIR;
    process.env.TMPDIR = path.join(claude.folder, 'missing');
    try {
      expect(await ask()).toEqual({ ok: false, failure: 'failed' });
    } finally {
      if (kept === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = kept;
    }
  });

  it.each([false, true])('ends a program over its time limit and what it started (it ignores SIGTERM: %s)', async (ignoreSigterm) => {
    claude.play({ answers: [{ hang: true, ignoreSigterm }] });

    // Time enough for the stand-in to start on a loaded machine.
    expect(await ask(3_000)).toEqual({ ok: false, failure: 'timeout' });
    const [call] = claude.asked();
    expect(running(call!.pid)).toBe(false);
    // Killed, it is there until the system has taken note of its end.
    await vi.waitFor(() => expect(running(call!.childPid!)).toBe(false), { timeout: 10_000 });
    expect(fs.existsSync(path.dirname(call!.systemFile))).toBe(false);
  });
});
