// What the pages and the API show of a check: from its stored answers while it runs, from the stored
// result once it is done.

import { checkPosts, checkRecord, drawnBefore, REFUSED, type CheckRecord, type PostRow } from '../db/scopeChecks.js';
import * as db from '../db.js';
import type { ScopeCheckView, ScopeMeasurement, ScopeReading } from '../../shared/scopeCheck.js';
import type { Id } from '../../shared/types.js';
import type { KnownPosts } from './estimate.js';
import { examplesFor, knownPosts, matching, searchView, storedSearch } from './search.js';
import { stageGroup, type StoredReading } from './reading.js';
import { bandOf, estimateStages, type StageGroup } from './secondStage.js';

/** The groups of a check as they are answered and read so far, and whether it is another look after an earlier check. */
export function countsOf(check: CheckRecord): { selected: StageGroup; leftOut: StageGroup; known: KnownPosts; again: boolean } {
  const rows = checkPosts(check.id);
  return {
    selected: stageGroup(rows, 'selected', check.groups.selected, check.selectedSize),
    leftOut: stageGroup(rows, 'left_out', check.groups.leftOut, check.leftOutSize),
    known: knownPosts(rows, storedSearch(check)?.found ?? []),
    again: drawnBefore(check),
  };
}

/** The sample of a group in numbers: a post matches as the reader says where it read it, else as Jev. */
function sampleOf(rows: PostRow[], group: 'selected' | 'left_out') {
  const sample = rows.filter((r) => r.stratum === group && r.place !== null);
  const answered = sample.filter((r) => r.probability !== null);
  return { answered: answered.length, matching: answered.filter(matching).length, refused: sample.filter((r) => r.failure === REFUSED).length };
}

export function measurementOf(check: CheckRecord, draws?: number): ScopeMeasurement {
  if (check.result) return JSON.parse(check.result) as ScopeMeasurement;
  const c = countsOf(check);
  const rows = checkPosts(check.id);
  // With every left-out post in the sample nothing is known that it didn’t hold: the estimate has it all (#151).
  const beside = c.leftOut.asked < c.leftOut.posts ? c.known : undefined;
  const m = estimateStages(c.selected, c.leftOut, check.limits, draws, beside, { again: c.again, byJev: check.about === 'criteria' });
  const a = m.selected.point;
  const b = m.leftOut.point;
  const point = a !== null && b !== null && a + b > 0 ? a / (a + b) : null;
  const read = [...c.selected.bands, ...c.leftOut.bands].reduce((n, band) => n + band.read, 0);
  return {
    state: m.state,
    read,
    selected: { posts: c.selected.posts, asked: c.selected.asked, ...sampleOf(rows, 'selected'), ...m.selected },
    leftOut: { posts: c.leftOut.posts, asked: c.leftOut.asked, ...sampleOf(rows, 'left_out'), ...m.leftOut, known: c.known.matching },
    share: m.share && { ...m.share, point },
    results: m.results,
  };
}

/** What the stronger model did, from what was stored and the answers on the posts. */
function readingOf(check: CheckRecord, rows: PostRow[]): ScopeReading | null {
  if (!check.reading) return null;
  const { planned, limited, costKnown, note, why } = JSON.parse(check.reading) as StoredReading;
  const under = rows.filter((r) => r.place !== null && r.probability !== null && bandOf(r.probability) === 0);
  return {
    model: check.readerModel,
    read: rows.filter((r) => r.reader !== null).length,
    planned,
    note,
    ...(why ? { why } : {}),
    limited,
    costKnown,
    underPosts: under.length,
    underRead: under.filter((r) => r.reader !== null).length,
  };
}

/** While a check runs its numbers aren't shown, so they are worked out roughly and quickly. */
const ROUGH_DRAWS = 200;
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
    about: check.about,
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
    measurement: measurementOf(check, check.status === 'running' ? ROUGH_DRAWS : undefined),
    reading: readingOf(check, rows),
    search: searchView(check, rows),
    examples: check.status === 'done' ? examplesFor(check) : [],
  };
}
