/**
 * A stand-in for Claude Code: a program named `claude` in a folder of its own, which is all that `PATH` then
 * holds. A real `claude` is reached by no test, with or without this one (onlyThisMachine.mjs). Because the app passes only an allow-list of variables on,
 * a test can't tell the program what to do through one: it reads `scenario.json` beside itself and writes what
 * it received to `calls.jsonl` there. The program is claude-stand-in.cjs.
 *
 *   const claude = claudeStandIn();
 *   claude.play({ answers: [{ fixture: 'badtoken' }, { fixture: 'haiku' }] });
 *   …
 *   claude.calls();   // every start, also of `--version` and `auth status`
 *   claude.asked();   // only the requests to a model
 *   claude.remove();  // gives `PATH` back
 *
 * `answers` answer the requests in this order; the last one answers all further ones. A `fixture` is the name of
 * a file in tests/fixtures/claude-code. As the real one, it refuses a request whose file with the system prompt
 * is missing.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CLAUDE_STAND_IN } from './onlyThisMachine.mjs';

type Answer =
  | {
      fixture: string;
      /** In place of the `none` of the `init` event. */
      apiKeySource?: string;
      /** A text that the program writes to stderr and puts into its answer. */
      secret?: string;
      /** In place of the fixture's answer. */
      text?: string;
      /** The used share of the week that the report says, from 0 to 1. */
      weekUsed?: number;
      /** In place of every reset time of the report, in seconds since 1970. */
      resetsAt?: number;
    }
  /** As a version that doesn't know one of the options. */
  | { unknownOption: true }
  /** Never answers, and has started a program of its own that ignores SIGTERM. */
  | { hang: true; ignoreSigterm?: boolean };

export interface Scenario {
  /** What `--version` says; a current one when left out. */
  version?: string;
  /** What `auth status` says: a login with a plan when left out. */
  auth?: 'logged out' | 'token';
  /** `ok` when left out, or without a login the refusal that goes with it. */
  answers?: Answer[];
}

export interface Call {
  pid: number;
  /** The program that a hanging one started. */
  childPid?: number;
  args: string[];
  env: Record<string, string>;
  stdin: string;
  cwd: string;
  /** What lay in the folder it was started in. */
  files: string[];
  /** What the file with the system prompt held, of a request. */
  system: string;
  systemFile: string;
  /** The rights of that file's folder and of the file, such as `700`. */
  rights: [string, string];
}

/** One answer that every chat role can read: each takes the fields it knows. */
export const ANY_ANSWER = JSON.stringify({
  findings: [1, 2, 3].map((post) => ({ post, quote: 'about the harbour', translation: 'T', values: {} })),
  items: [1, 2, 3].map((post) => ({ post, gist: 'The harbour.', topic: 'harbour', importance: 4 })),
  words: ['harbour'],
  groups: [],
  ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`p${i}`, true])),
  title: 'The harbour',
  summary: 'What was said about the harbour.',
  sections: [{ id: 'a', heading: 'A', blocks: [{ type: 'paragraph', text: 'The harbour.' }], title: 'A', statements: [{ text: 'The harbour.', findings: [1] }] }],
});

export function claudeStandIn() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), CLAUDE_STAND_IN));
  const program = path.join(folder, 'claude');
  const source = fs.readFileSync(new URL('./claude-stand-in.cjs', import.meta.url), 'utf8');
  const fixtures = path.join(process.cwd(), 'tests', 'fixtures', 'claude-code');
  // This Node by its full path: `PATH` holds nothing but the stand-in.
  fs.writeFileSync(program, `#!${process.execPath}\nconst FIXTURES = ${JSON.stringify(fixtures)};\n${source}`, { mode: 0o755 });
  const before = process.env.PATH;
  process.env.PATH = folder;
  const log = path.join(folder, 'calls.jsonl');

  const calls = (): Call[] =>
    fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as Call) : [];

  return {
    folder,
    /** What it does from now on. Forgets the calls so far. */
    play(scenario: Scenario): void {
      fs.rmSync(log, { force: true });
      fs.writeFileSync(path.join(folder, 'scenario.json'), JSON.stringify(scenario));
    },
    calls,
    asked: () => calls().filter((call) => call.args[0] === '-p'),
    remove(): void {
      process.env.PATH = before;
      fs.rmSync(folder, { recursive: true, force: true });
    },
  };
}
