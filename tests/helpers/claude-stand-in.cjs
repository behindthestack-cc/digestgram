// The stand-in for Claude Code. claudeStandIn.ts says what it does, and puts `#!<node>` and FIXTURES above it.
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
const call = { pid: process.pid, args, env, stdin, cwd: process.cwd(), files: fs.readdirSync('.') };
fs.appendFileSync(log, `${JSON.stringify(call)}\n`);

/** `process.exitCode` and not `process.exit`, which would cut off what is still being written. */
function end(out, code, err = '') {
  process.stdout.write(out);
  process.stderr.write(err);
  process.exitCode = code;
}

function answer({ fixture, apiKeySource, secret, unknownOption, hang, ignoreSigterm }) {
  if (hang) {
    if (ignoreSigterm) process.on('SIGTERM', () => {});
    setInterval(() => {}, 1000);
    return;
  }
  if (unknownOption) return end('', 1, `${said['unknown option'].stderr.replace('--no-such-option', '--restricted')}\n`);
  const events = fs.readFileSync(path.join(FIXTURES, `${fixture}.jsonl`), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  for (const event of events) {
    if (apiKeySource && event.subtype === 'init') event.apiKeySource = apiKeySource;
    if (secret && event.type === 'result') event.result = `${event.result} ${secret}`;
  }
  const failed = events.some((event) => event.type === 'result' && event.is_error);
  end(events.map((event) => `${JSON.stringify(event)}\n`).join(''), failed ? 1 : 0, secret ? `request failed for ${secret}\n` : '');
}

if (args[0] === '--version') {
  end(`${scenario.version ?? said.version}\n`, 0);
} else if (args[0] === 'auth') {
  const key = { 'logged out': 'auth status, not logged in', token: 'auth status, any token in CLAUDE_CODE_OAUTH_TOKEN' }[scenario.auth];
  const { exit, ...status } = said[key ?? 'auth status, logged in'];
  end(`${JSON.stringify(status)}\n`, exit);
} else {
  const answers = scenario.answers ?? [{ fixture: 'haiku' }];
  answer(answers[Math.min(askedBefore, answers.length - 1)]);
}
