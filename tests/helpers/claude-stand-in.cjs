// The stand-in for Claude Code. claudeStandIn.ts says what it does, and puts `#!<node>` and FIXTURES above it.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const beside = (name) => path.join(__dirname, name);
const scenario = JSON.parse(fs.readFileSync(beside('scenario.json'), 'utf8'));
const said = require(path.join(FIXTURES, 'version-and-auth.json'));
const args = process.argv.slice(2);
const asks = args[0] === '-p';

const env = { ...process.env };
delete env.__CF_USER_TEXT_ENCODING; // macOS adds it to every program.

const stdin = asks ? fs.readFileSync(0, 'utf8') : '';
const log = beside('calls.jsonl');
const askedBefore = fs.existsSync(log)
  ? fs.readFileSync(log, 'utf8').split('\n').filter((line) => line && JSON.parse(line).args[0] === '-p').length
  : 0;
const answers = scenario.answers ?? [{ fixture: scenario.auth === 'logged out' ? 'nologin' : 'haiku' }];
const chosen = answers[Math.min(askedBefore, answers.length - 1)];

/** Longer than any test, and not for good, so that a red one leaves nothing behind. */
const HANGS_MS = 120_000;
const stubborn = `process.on('SIGTERM', () => {}); setTimeout(() => {}, ${HANGS_MS})`;
const child = asks && chosen.hang ? spawn(process.execPath, ['-e', stubborn], { stdio: 'ignore' }) : undefined;

const systemFile = asks ? args[args.indexOf('--system-prompt-file') + 1] : undefined;
const hasSystem = asks && args.includes('--system-prompt-file') && fs.existsSync(systemFile);
const rights = (file) => (fs.statSync(file).mode & 0o777).toString(8);
const told = hasSystem ? { system: fs.readFileSync(systemFile, 'utf8'), systemFile, rights: [rights(path.dirname(systemFile)), rights(systemFile)] } : {};

const call = { pid: process.pid, childPid: child?.pid, args, env, stdin, cwd: process.cwd(), files: fs.readdirSync('.'), ...told };
fs.appendFileSync(log, `${JSON.stringify(call)}\n`);

/** `process.exitCode` and not `process.exit`, which would cut off what is still being written. */
function end(out, code, err = '') {
  process.stdout.write(out);
  process.stderr.write(err);
  process.exitCode = code;
}

function answer({ fixture, apiKeySource, secret, text, weekUsed, resetsAt, unknownOption, hang, ignoreSigterm }) {
  if (hang) {
    if (ignoreSigterm) process.on('SIGTERM', () => {});
    setTimeout(() => {}, HANGS_MS);
    return;
  }
  if (unknownOption) return end('', 1, `${said['unknown option'].stderr.replace('--no-such-option', '--restricted')}\n`);
  const events = fs.readFileSync(path.join(FIXTURES, `${fixture}.jsonl`), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  for (const event of events) {
    if (apiKeySource && event.subtype === 'init') event.apiKeySource = apiKeySource;
    if (event.type === 'rate_limit_event') report(event.rate_limit_info, weekUsed, resetsAt);
    if (text !== undefined && event.type === 'result') event.result = text;
    if (secret && event.type === 'result') event.result = `${event.result} ${secret}`;
  }
  const result = events.find((event) => event.type === 'result');
  // Without a result it was ended from outside, by SIGTERM.
  const code = result ? Number(result.is_error) : 143;
  end(events.map((event) => `${JSON.stringify(event)}\n`).join(''), code, secret ? `request failed for ${secret}\n` : '');
}

/** Puts the test's share and reset time into the report of the plan. */
function report(info, weekUsed, resetsAt) {
  const windows = info.unifiedWindows ?? {};
  if (weekUsed !== undefined) windows.seven_day.utilization = weekUsed;
  if (resetsAt === undefined) return;
  info.resetsAt = resetsAt;
  for (const window of Object.values(windows)) window.resetsAt = resetsAt;
}

if (args[0] === '--version') {
  end(`${scenario.version ?? said.version}\n`, 0);
} else if (args[0] === 'auth') {
  const key = { 'logged out': 'auth status, not logged in', token: 'auth status, any token in CLAUDE_CODE_OAUTH_TOKEN' }[scenario.auth];
  const { exit, ...status } = said[key ?? 'auth status, logged in'];
  end(`${JSON.stringify(status)}\n`, exit);
} else if (!hasSystem) {
  end('', 1, `Error: System prompt file not found: ${systemFile}\n`);
} else {
  answer(chosen);
}
