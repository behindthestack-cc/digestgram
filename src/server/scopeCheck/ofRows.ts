// The estimate of a check from its posts, with a person's answers where there are any. The app
// (view.ts) and the replay of the measurement both go through here, so that the one is tested by the
// other (#167). Pure numbers.

import { REFUSED, type PostRow } from '../db/scopeChecks.js';
import type { ScopeLimits } from '../../shared/scopeCheck.js';
import type { KnownPosts } from './estimate.js';
import { stageGroup } from './reading.js';
import { knownPosts, matching } from './search.js';
import { bandOf, estimateStages, type StageEstimate, type StageGroup } from './secondStage.js';

export interface OfCheck {
  /** All posts of each group, and how many of them the sample was to hold. */
  groups: { selected: number; leftOut: number };
  selectedSize: number;
  leftOutSize: number;
  /** The left-out posts the search found. */
  found: number[];
  again: boolean;
  byJev?: boolean;
}

/** The sample of a group in numbers: a post matches as a person or the reader says, else as Jev. */
export function sampleOf(rows: PostRow[], group: 'selected' | 'left_out') {
  const sample = rows.filter((r) => r.stratum === group && r.place !== null);
  const answered = sample.filter((r) => r.probability !== null);
  return { answered: answered.length, matching: answered.filter(matching).length, refused: sample.filter((r) => r.failure === REFUSED).length };
}

export function estimateOfRows(rows: PostRow[], of: OfCheck, limits: ScopeLimits, draws?: number): { selected: StageGroup; leftOut: StageGroup; known: KnownPosts; estimate: StageEstimate } {
  const selected = stageGroup(rows, 'selected', of.groups.selected, of.selectedSize);
  const leftOut = stageGroup(rows, 'left_out', of.groups.leftOut, of.leftOutSize);
  const known = knownPosts(rows, of.found);
  // With every left-out post in the sample nothing is known that it didn’t hold: the estimate has it all (#151).
  // What a person says matters is known all the same, and the range doesn’t end below it (#167).
  const matters = rows.filter((r) => r.stratum === 'left_out' && r.judged === true).length;
  const theirs = matters > 0 ? { matching: matters, surely: matters, byHand: matters, found: 0, foundMatching: 0, foundOpen: 0, rest: sampleOf(rows, 'left_out') } : undefined;
  const beside = leftOut.asked < leftOut.posts ? known : theirs;
  // “Doesn’t matter” takes posts away from the left-out ones alone, so it never makes the share lower than the other answers do.
  const dismissed = rows.some((r) => r.stratum === 'left_out' && r.judged === false);
  const shareFrom = dismissed ? estimateOfRows(rows.map((r) => (r.judged === false ? { ...r, judged: null } : r)), of, limits, draws).estimate.share?.low : undefined;
  const answers = rows
    .filter((r) => r.stratum === 'left_out' && r.judged != null)
    .map((r) => ({ matters: r.judged!, band: r.place !== null && r.reader !== null && r.probability !== null ? bandOf(r.probability) : null }));
  const estimate = estimateStages(selected, leftOut, limits, draws, beside, { again: of.again, byJev: of.byJev, shareFrom, answers });
  return { selected, leftOut, known, estimate };
}
