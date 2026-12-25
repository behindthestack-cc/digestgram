// What the pages and the API show of a check: from its stored answers while it runs, from the stored
// result once it is done.

import { checkPosts, checkRecord, REFUSED, type CheckRecord } from '../db/scopeChecks.js';
import * as db from '../db.js';
import { isMatch, type ScopeCheckView, type ScopeMeasurement } from '../../shared/scopeCheck.js';
import type { Id } from '../../shared/types.js';
import { measure, type CheckCounts, type KnownPosts } from './estimate.js';
import { examplesFor, knownPosts, searchView, storedSearch } from './search.js';

/** The groups of a check as they are answered so far. */
export function countsOf(check: CheckRecord): CheckCounts {
  const rows = checkPosts(check.id);
  const of = (group: 'selected' | 'left_out', posts: number, asked: number) => {
    const sample = rows.filter((r) => r.stratum === group && r.place !== null);
    const answered = sample.filter((r) => r.probability !== null);
    return { posts, asked, answered: answered.length, matching: answered.filter((r) => isMatch(r.probability!)).length, refused: sample.filter((r) => r.failure === REFUSED).length };
  };
  const known: KnownPosts = knownPosts(rows, storedSearch(check)?.found ?? []);
  return {
    selected: of('selected', check.groups.selected, check.selectedSize),
    leftOut: { ...of('left_out', check.groups.leftOut, check.leftOutSize), known },
  };
}

export function measurementOf(check: CheckRecord, counts?: CheckCounts): ScopeMeasurement {
  if (check.result) return JSON.parse(check.result) as ScopeMeasurement;
  const c = counts ?? countsOf(check);
  const m = measure(c, check.limits);
  const a = m.selected.point;
  const b = m.leftOut.point;
  const point = a !== null && b !== null && a + b > 0 ? a / (a + b) : null;
  const { known, ...leftOut } = c.leftOut;
  return {
    state: m.state,
    selected: { ...c.selected, ...m.selected },
    leftOut: { ...leftOut, ...m.leftOut, known: known?.matching ?? 0 },
    share: m.share && { ...m.share, point },
    results: m.results,
  };
}

/** A finished check never changes, and the form asks for it at each pause: its view is kept. */
const finished = new Map<Id, Omit<ScopeCheckView, 'larger'>>();
const VIEWS = 8;

export function scopeView(id: Id): Omit<ScopeCheckView, 'larger'> | null {
  const check = checkRecord(id);
  const has = check && finished.get(id);
  if (has && check.status === 'done') return has;
  const view = buildView(id, check);
  if (view?.status === 'done') {
    finished.set(id, view);
    if (finished.size > VIEWS) finished.delete(finished.keys().next().value!);
  }
  return view;
}

function buildView(id: Id, check: CheckRecord | null): Omit<ScopeCheckView, 'larger'> | null {
  const run = check && db.getRun(check.runId);
  if (!check || !run) return null;
  const rows = checkPosts(id);
  return {
    id,
    runId: check.runId,
    selectionId: check.selectionId,
    status: check.status,
    superseded: check.superseded,
    error: run.error,
    question: check.question,
    columns: check.columns,
    postQuestion: check.postQuestion,
    ownQuestion: check.postQuestion !== check.madeQuestion,
    seed: check.seed,
    model: check.model,
    wording: check.wording,
    limits: check.limits,
    costUsd: run.stats.cost.totalUsd,
    createdAt: check.createdAt,
    notSampled: check.groups.notSampled,
    smaller: check.smaller,
    asked: rows.length,
    answered: rows.filter((r) => r.probability !== null).length,
    measurement: measurementOf(check),
    search: searchView(check, rows),
    examples: check.status === 'done' ? examplesFor(check) : [],
  };
}
