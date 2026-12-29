/**
 * A Stryker checker that lets only the picked mistakes run (#242). Stryker has no setting for "one mistake per
 * line", and a checker only sees mistakes that some test of its part reaches, so the pick is made once, before the
 * parts start, and handed over as a file of keys. Loaded by Node itself, so it imports nothing of this repo.
 * `new-tests` also gets a reporter from here.
 */
import fs from 'node:fs';
import path from 'node:path';

export interface Place {
  fileName: string;
  mutatorName: string;
  replacement: string;
  location: { start: { line: number; column: number }; end: { line: number; column: number } };
}

/** The same mistake under the same name in the plan, in a part and in the merged result. Positions count from 0. */
export function keyOf(m: Place): string {
  const { start, end } = m.location;
  return [path.relative(process.cwd(), path.resolve(m.fileName)), start.line, start.column, end.line, end.column, m.mutatorName, m.replacement].join('|');
}

/** What Stryker knows of a mistake before it tries it: who covers it, and whether it lies outside every test. */
type Mutant = Place & { id: string; static?: boolean; coveredBy?: string[] };

/**
 * For `new-tests` (#251), which has little time: the ids of the new tests, as `file#name`, and the source files a new
 * test file imports. Only mistakes that a new test may reach are tried then.
 */
interface New {
  tests: string[];
  sources: string[];
}

/**
 * The order in which `new-tests` tries them, so that a run cut off has something on most new tests: next is the mistake
 * whose new tests have had the fewest so far, the cheapest of those. A mistake outside every test runs all, so it is last.
 */
function spread(mutants: Mutant[], wanted: Set<string>): Mutant[] {
  const had = new Map<string, number>();
  const gain = (m: Mutant) => (m.coveredBy ?? []).reduce((n, t) => (wanted.has(t) ? n + 1 / (1 + (had.get(t) ?? 0)) ** 2 : n), 0);
  const open = [...mutants];
  const out: Mutant[] = [];
  while (open.length) {
    const before = (a: Mutant, b: Mutant) => Number(!!a.static) - Number(!!b.static) || gain(b) - gain(a) || (a.coveredBy?.length ?? 0) - (b.coveredBy?.length ?? 0);
    const best = open.reduce((found, m, i) => (before(m, open[found]!) < 0 ? i : found), 0);
    const [next] = open.splice(best, 1) as [Mutant];
    out.push(next);
    for (const t of next.coveredBy ?? []) had.set(t, (had.get(t) ?? 0) + 1);
  }
  return out;
}

class Pick {
  static inject = [] as const;
  private readonly picked = new Set<string>(JSON.parse(fs.readFileSync(process.env.MISTAKES_PICKS ?? '', 'utf8')));
  private readonly wanted: New | undefined = process.env.MISTAKES_NEW ? JSON.parse(fs.readFileSync(process.env.MISTAKES_NEW, 'utf8')) : undefined;
  private readonly tests = new Set(this.wanted?.tests);
  async init() {}
  private tried(m: Mutant) {
    if (!this.picked.has(keyOf(m))) return false;
    if (!this.wanted) return true;
    return !!m.coveredBy?.some((t) => this.tests.has(t)) || (!!m.static && this.wanted.sources.includes(keyOf(m).split('|')[0]!));
  }
  async check(mutants: Mutant[]) {
    return Object.fromEntries(mutants.map((m) => [m.id, this.tried(m) ? { status: 'passed' } : { status: 'compileError', reason: 'not picked' }]));
  }
  async group(mutants: Mutant[]) {
    return (this.wanted ? spread(mutants, this.tests) : mutants).map((m) => [m.id]);
  }
}

/**
 * Writes down each thing as soon as Stryker knows it, a line each: its report comes only at the end, and `new-tests`
 * stops it before that when its time is up.
 */
class Tried {
  static inject = [] as const;
  private write(line: unknown) {
    fs.appendFileSync(process.env.MISTAKES_TRIED ?? '', `${JSON.stringify(line)}\n`);
  }
  onDryRunCompleted({ result }: { result: { tests: { id: string }[] } }) {
    this.write({ tests: result.tests.map((t) => t.id) });
  }
  onMutationTestingPlanReady({ mutantPlans }: { mutantPlans: { mutant: Mutant }[] }) {
    this.write({ plan: mutantPlans.map(({ mutant }) => ({ id: mutant.id, key: keyOf(mutant), static: mutant.static, coveredBy: mutant.coveredBy })) });
  }
  onMutantTested(result: { id: string; status: string }) {
    const { id, status, statusReason, testsCompleted, killedBy, coveredBy, static: outside } = result as Record<string, unknown> & typeof result;
    this.write({ result: { id, status, statusReason, testsCompleted, killedBy, coveredBy, static: outside } });
  }
}

export const strykerPlugins = [
  { kind: 'Checker', name: 'pick', injectableClass: Pick },
  { kind: 'Reporter', name: 'tried', injectableClass: Tried },
];
