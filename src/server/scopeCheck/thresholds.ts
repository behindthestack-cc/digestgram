// Lower thresholds for a selection that left out posts its own criteria ask for (#149): the highest
// pair that would have let in 80% of those found, on Jev's stored answers. No model.

import { judgeAgain } from '../pipeline/jev.js';
import type { SelectionSettings } from '../../shared/selectionSettings.js';
import type { JevVerdict } from '../../shared/types.js';
import { isWithoutAnswer } from '../../shared/verdicts.js';

/** How many of the found posts the thresholds let in at least, by number and by what they stand for. */
export const LET_IN = 0.8;
const STEP = 0.05;

/** A left-out post that was found to match: the selection's answer on it, and how many posts it stands for. */
export interface FoundAnswer {
  verdict: JevVerdict | null;
  stands: number;
}

export interface KeptOut {
  promotion: number;
  off_topic: number;
  unanswered: number;
}

export interface Suggested {
  relevanceThreshold: number;
  minSignal: number;
  /** False: no pair lets in enough of them; the thresholds are then the selection's. */
  reaches: boolean;
  found: number;
  /** Of the found posts, how many the pair lets in. */
  letIn: number;
  /** Of the found posts, those that no threshold lets in, by why. */
  keptOut: KeptOut;
}

type Thresholds = Pick<SelectionSettings, 'relevanceThreshold' | 'minSignal' | 'dropKinds'>;

const answered = (v: JevVerdict | null): v is JevVerdict => v !== null && !isWithoutAnswer(v.reason);

/** The values worth trying: what the selection has, and the steps of 0.05 below it. */
const candidates = (now: number): number[] => [
  now,
  ...Array.from({ length: Math.floor(now / STEP + 1e-9) + 1 }, (_, i) => (Math.floor(now / STEP + 1e-9) - i) / 20).filter((v) => v < now),
];

export function suggestThresholds(found: FoundAnswer[], now: Thresholds, others: JevVerdict[]): Suggested {
  const keptOut: KeptOut = { promotion: 0, off_topic: 0, unanswered: 0 };
  for (const { verdict } of found) {
    if (!answered(verdict)) keptOut.unanswered++;
    else {
      const kind = now.dropKinds.find((k) => k === verdict.kind);
      if (kind) keptOut[kind]++;
    }
  }
  const same = { relevanceThreshold: now.relevanceThreshold, minSignal: now.minSignal };
  const none: Suggested = { ...same, reaches: false, found: found.length, letIn: 0, keptOut };
  if (found.length === 0) return none;
  const total = found.reduce((n, f) => n + f.stands, 0);
  const inAt = (at: Thresholds) => found.filter((f) => answered(f.verdict) && judgeAgain(f.verdict, at).keep);
  const enough = (at: Thresholds) => {
    const list = inAt(at);
    return list.length >= LET_IN * found.length - 1e-9 && list.reduce((n, f) => n + f.stands, 0) >= LET_IN * total - 1e-9;
  };
  /** For each relevance, the highest signal that lets enough in. */
  const pairs: { relevanceThreshold: number; minSignal: number }[] = [];
  const signals = candidates(now.minSignal);
  for (const relevanceThreshold of candidates(now.relevanceThreshold)) {
    const minSignal = signals.find((s) => enough({ ...now, relevanceThreshold, minSignal: s }));
    if (minSignal !== undefined) pairs.push({ relevanceThreshold, minSignal });
  }
  // Highest: none of the other pairs is higher in one value without being lower in the other.
  const highest = pairs.filter(
    (a) => !pairs.some((b) => b !== a && b.relevanceThreshold >= a.relevanceThreshold && b.minSignal >= a.minSignal),
  );
  const more = (p: { relevanceThreshold: number; minSignal: number }) => others.filter((v) => answered(v) && judgeAgain(v, { ...now, ...p }).keep).length;
  const best = highest
    .map((p) => ({ p, more: more(p) }))
    .sort((a, b) => a.more - b.more || b.p.relevanceThreshold - a.p.relevanceThreshold)[0];
  if (!best) return none;
  return { ...best.p, reaches: true, found: found.length, letIn: inAt({ ...now, ...best.p }).length, keptOut };
}
