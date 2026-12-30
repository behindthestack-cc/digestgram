/**
 * A Stryker checker that lets only the picked mistakes run (#242). Stryker has no setting for "one mistake per
 * line", and a checker only sees mistakes that some test of its part reaches, so the pick is made once, before the
 * parts start, and handed over as a file of keys. Loaded by Node itself, so it imports nothing of this repo.
 * A part's reporter is here, too.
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

class Pick {
  static inject = [] as const;
  private readonly picked = new Set<string>(JSON.parse(fs.readFileSync(process.env.MISTAKES_PICKS ?? '', 'utf8')));
  async init() {}
  async check(mutants: (Place & { id: string })[]) {
    return Object.fromEntries(mutants.map((m) => [m.id, this.picked.has(keyOf(m)) ? { status: 'passed' } : { status: 'compileError', reason: 'not picked' }]));
  }
  async group(mutants: { id: string }[]) {
    return mutants.map((m) => [m.id]);
  }
}

/**
 * Writes a line once the plan of the mistakes is ready, which is after Stryker's first run without any mistake: so
 * `ci.ts` can tell a part that broke off before that.
 */
class Tried {
  static inject = [] as const;
  onMutationTestingPlanReady() {
    fs.appendFileSync(process.env.MISTAKES_TRIED ?? '', '{"plan":true}\n');
  }
}

export const strykerPlugins = [
  { kind: 'Checker', name: 'pick', injectableClass: Pick },
  { kind: 'Reporter', name: 'tried', injectableClass: Tried },
];
