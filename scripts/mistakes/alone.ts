/**
 * Takes the chance hits out of a part's report (#250). A mistake is tried only with the tests that reach it, and a few
 * tests are red without the others of their file, whatever the mistake does. So of the tests that noticed something as
 * many as needed run alone on the unchanged code. A mistake counts when one of those that noticed it is green there.
 * Where none is, it is planted and their whole files run.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { testName } from './result.js';
import { end, type Report } from './stryker.js';

type Mutant = Report['files'][string]['mutants'][number];
interface Named {
  file: string;
  name: string;
}

/** For one run of vitest, so that a mistake that hangs doesn't hold up the part. */
const LIMIT = 600_000;

/** Whether these test files, or the one test of them, ran and nothing was red. */
function green(files: string[], report: string, test?: string): Promise<boolean> {
  fs.rmSync(report, { force: true });
  // Stryker cuts the blanks off the ends of a name.
  const only = test ? ['-t', `^\\s*${test.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`] : [];
  // The limits of a mistake run (`vitest.config.ts`): a test that is only slow must not be taken for a red one.
  const args = ['vitest', 'run', ...files, ...only, '--testTimeout=300000', '--hookTimeout=300000', '--reporter=json', `--outputFile=${report}`];
  return new Promise((resolve) => {
    const child = spawn('npx', args, { stdio: 'ignore', detached: true });
    const timer = setTimeout(() => end(child), LIMIT);
    child.on('close', (code) => {
      clearTimeout(timer);
      // Its exit code also tells of an error outside every test, but a run in which no test bears the name is green, too.
      resolve(code === 0 && JSON.parse(fs.readFileSync(report, 'utf8')).numPassedTests > 0);
    });
  });
}

/** The source file with the mistake in it. The report counts lines and columns from 1. */
function planted(text: string, { location: { start, end }, replacement }: Mutant): string {
  const lines = text.split('\n');
  const offset = (at: { line: number; column: number }) => lines.slice(0, at.line - 1).reduce((n, l) => n + l.length + 1, 0) + at.column - 1;
  return text.slice(0, offset(start)) + replacement + text.slice(offset(end));
}

/**
 * Changes `report`: a test that is red alone notices nothing, and a mistake that only such tests noticed survived,
 * unless their whole files are red with it, too. A test beside a green one may not have been tried, and keeps its name
 * there although it may be red alone. Returns the names of the tests that were red alone. `out` takes the reports of
 * vitest.
 */
export async function dropChanceHits(report: Report, out: string, atOnce: number): Promise<string[]> {
  const tests = new Map<string, Named>();
  for (const [file, { tests: list }] of Object.entries(report.testFiles ?? {})) {
    for (const { id, name } of list) tests.set(id, { file: path.relative('.', path.resolve(file)), name });
  }
  // With a mistake outside every test (`static`) the whole files ran, so a red test is no chance hit.
  const noticed = Object.entries(report.files).flatMap(([source, { mutants }]) => mutants.filter((m) => m.status === 'Killed' && !m.static && m.killedBy?.length).map((m) => ({ source, m })));
  const alone = new Map<string, boolean>();
  const verified = (m: Mutant) => m.killedBy!.some((id) => alone.get(id));
  for (;;) {
    // As few tests as may be: the one that noticed most of what is open, then the next of what it leaves open.
    let open = noticed.filter(({ m }) => !verified(m) && m.killedBy!.some((id) => !alone.has(id)));
    const pick: string[] = [];
    while (open.length) {
      const of = new Map<string, number>();
      for (const { m } of open) for (const id of m.killedBy!) if (!alone.has(id)) of.set(id, (of.get(id) ?? 0) + 1);
      const most = [...of].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
      pick.push(most);
      open = open.filter(({ m }) => !m.killedBy!.includes(most));
    }
    if (pick.length === 0) break;
    const queue = [...pick];
    await Promise.all(
      Array.from({ length: atOnce }, async (_, worker) => {
        for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
          const { file, name } = tests.get(id)!;
          alone.set(id, await green([file], `${out}/alone-${worker}.json`, name));
        }
      }),
    );
  }
  const red = (id: string) => alone.get(id) === false;
  // One after the other: each changes a source file while it runs.
  for (const { source, m } of noticed) {
    if (verified(m)) {
      m.killedBy = m.killedBy!.filter((id) => !red(id));
      continue;
    }
    const files = [...new Set(m.killedBy!.map((id) => tests.get(id)!.file))];
    const text = fs.readFileSync(source, 'utf8');
    let real: boolean;
    try {
      fs.writeFileSync(source, planted(text, m));
      real = !(await green(files, `${out}/alone-planted.json`));
    } finally {
      fs.writeFileSync(source, text);
    }
    console.log(`${source}:${m.location.start.line}: noticed only by tests that are red alone; with their whole files ${real ? 'red, so it counts' : 'green, so it does not'}.`);
    if (!real) Object.assign(m, { status: 'Survived', killedBy: [] });
  }
  return [...alone.keys()].filter(red).map((id) => testName(tests.get(id)!));
}
