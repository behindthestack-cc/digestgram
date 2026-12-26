/**
 * What is written about runs, as the database gets it: every version of a run's row, every event,
 * every note kept of a check and the end of a walk's reading, in the order they were written. Triggers
 * write it down, so it holds whichever module does the writing. Each run gives one text, compared with
 * tests/golden/run-record/<name>.txt: a new row whole, a changed one by what changed, the last one whole.
 * Ids and times are replaced, the same one by the same name: the clock of the test never says a time
 * twice, so two equal times were read once. CAPTURE_GOLDEN=1 writes the files.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { expect } from 'vitest';

const DIR = path.join(process.cwd(), 'tests', 'golden', 'run-record');

const COLUMNS = ['kind', 'status', 'phase', 'error', 'project_id', 'collection_id', 'selection_id', 'analysis_id', 'comment_set_id', 'from_selection_id', 'digest_id'] as const;
type Row = { what: 'made' | 'row' | 'event' | 'note' | 'read'; run: string; a: string | null; b: string | null };

/** What can be made with a run. */
const MADE_WITH = {
  collection: 'SELECT created_at FROM collections WHERE id = r.collection_id',
  selection: 'SELECT created_at FROM selections WHERE id = r.selection_id',
  analysis: 'SELECT created_at FROM analyses WHERE id = r.analysis_id',
  comments: 'SELECT created_at FROM comment_sets WHERE id = r.comment_set_id',
  check: 'SELECT created_at FROM scope_checks WHERE run_id = r.id',
  trial: 'SELECT created_at FROM trials WHERE run_id = r.id',
};

/**
 * A clock that starts at noon of one day, since the days that posts fall on change what a request holds
 * and costs, and that goes on by at least a millisecond each time it is read.
 */
function tickingClock(): void {
  const Real = globalThis.Date;
  const by = Real.parse('2026-03-14T12:00:00Z') - Real.now();
  let last = 0;
  const now = () => (last = Math.max(last + 1, Real.now() + by));
  globalThis.Date = new Proxy(Real, {
    construct: (target, args, as) => Reflect.construct(target, args.length ? args : [now()], as) as object,
    get: (target, key) => (key === 'now' ? now : Reflect.get(target, key)),
  });
}

/** Called with the id of a run the moment its row is made, before its job has begun. */
export const made: { then?: (runId: string) => void } = {};

export function watchRuns(d: DatabaseSync): void {
  tickingClock();
  d.function('run_is_made', (id) => (made.then?.(id as string), null));
  const row = `json_object(${COLUMNS.map((c) => `'${c}', NEW.${c}`).join(', ')})`;
  d.exec(`
    CREATE TEMP TABLE run_record (n INTEGER PRIMARY KEY, what TEXT, run TEXT, a TEXT, b TEXT);
    CREATE TEMP TRIGGER run_made AFTER INSERT ON main.runs BEGIN INSERT INTO run_record (what, run, a, b) VALUES ('made', NEW.id, json_insert(${row}, '$.created_at', NEW.created_at, '$.updated_at', NEW.updated_at), NEW.stats_json); SELECT run_is_made(NEW.id); END;
    CREATE TEMP TRIGGER run_changed AFTER UPDATE ON main.runs BEGIN INSERT INTO run_record (what, run, a, b) VALUES ('row', NEW.id, ${row}, NEW.stats_json); END;
    CREATE TEMP TRIGGER run_said AFTER INSERT ON main.run_events BEGIN
      INSERT INTO run_record (what, run, a, b) VALUES ('event', NEW.run_id, NEW.type || ' ' || NEW.level || ' ' || json_quote(NEW.message), NEW.data_json); END;
    CREATE TEMP TRIGGER check_noted AFTER UPDATE OF note_json ON main.checks_of_runs WHEN NEW.note_json IS NOT NULL BEGIN
      INSERT INTO run_record (what, run, a) SELECT 'note', run_id, json_extract(NEW.note_json, '$.status') FROM scope_checks WHERE id = NEW.check_id; END;
    CREATE TEMP TRIGGER reading_ended AFTER UPDATE OF read_ended ON main.collections BEGIN
      INSERT INTO run_record (what, run) SELECT 'read', id FROM runs WHERE collection_id = NEW.id AND kind = 'walk'; END;
  `);
}

/** The places in a stored JSON whose value differs, by name. */
function changes(before: unknown, after: unknown, at = ''): string[] {
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (!isObject(before) || !isObject(after)) return JSON.stringify(before) === JSON.stringify(after) ? [] : [`${at}=${after === undefined ? 'gone' : JSON.stringify(after)}`];
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((k) => changes(before[k], after[k], at ? `${at}.${k}` : k));
}

function textOf(rows: Row[], madeWith: string): string {
  const lines: string[] = [];
  let last: { a: string; b: string } | null = null;
  for (const { what, a, b } of rows) {
    if (what === 'event') lines.push(`event ${a}${b === null ? '' : ` ${b}`}`);
    else if (what === 'note') lines.push(`the note of the check is kept: ${a}`);
    else if (what === 'read') lines.push('the reading of the collection has ended');
    else if (what === 'made') lines.push(`made ${a}`, `     ${b}`);
    else lines.push(`row   ${[...changes(JSON.parse(last!.a), JSON.parse(a!)), ...changes(JSON.parse(last!.b), JSON.parse(b!))].join(' ') || 'the same'}`);
    // The times of a new row are looked at once: every write moves the second.
    if (what === 'made' || what === 'row') last = { a: a!.replace(/,"created_at".*(?=})/, ''), b: b! };
  }
  return [...lines, `times ${madeWith}`, `ends  ${last!.a}`, `      ${last!.b}`, ''].join('\n');
}

const names = (text: string): string => {
  const seen = new Map<string, string>();
  const count = new Map<string, number>();
  return text
    .replace(/\b([a-z]{2,8})_([a-z0-9]{15,20})\b/g, (id, kind: string) => {
      if (!seen.has(id)) seen.set(id, `<${kind} ${count.set(kind, (count.get(kind) ?? 0) + 1).get(kind)}>`);
      return seen.get(id)!;
    })
    .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g, (time) => {
      if (!seen.has(time)) seen.set(time, `<time ${count.set('time', (count.get('time') ?? 0) + 1).get('time')}>`);
      return seen.get(time)!;
    })
    .replace(/("?durationMs"?[:=])\d+/g, '$1<ms>')
    .replace(/("appVersion":)"[^"]*"/g, '$1"<version>"');
};

export function expectRecord(d: DatabaseSync, name: string, runId: string): void {
  const rows = d.prepare('SELECT what, run, a, b FROM run_record WHERE run = ? ORDER BY n').all(runId) as Row[];
  const { at } = d.prepare(`SELECT json_object(${Object.entries(MADE_WITH).map(([k, q]) => `'${k}', (${q})`).join(', ')}) AS at FROM runs r WHERE id = ?`).get(runId) as { at: string };
  // Its own id has its own word: a record that names another run can't be told from one that names itself.
  const actual = names(textOf(rows, at).replaceAll(runId, '<this run>'));
  const file = path.join(DIR, `${name}.txt`);
  if (process.env.CAPTURE_GOLDEN === '1') {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(file, actual);
    return;
  }
  if (!fs.existsSync(file)) throw new Error(`Golden file missing: ${file}. Capture it with scripts/capture-golden.ts.`);
  expect(actual).toBe(fs.readFileSync(file, 'utf8'));
}
