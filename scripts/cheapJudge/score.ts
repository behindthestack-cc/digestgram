import { createHash } from 'node:crypto';
import type { Judged, Metric } from '../jevLanguages/metrics.js';

/** Which posts the cheap-reader measurement asks about, and the numbers it reports. */

/** Jev's relevance range in which a stronger model reads the post (spec #68). */
export const UNCLEAR = { from: 0.15, to: 0.65 };

export const isUnclear = (relevances: number[]): boolean => relevances.some((r) => r >= UNCLEAR.from && r <= UNCLEAR.to);
export const isBelow = (relevances: number[]): boolean => relevances.every((r) => r < UNCLEAR.from);

/** A fixed random order, the same on every machine. */
export function shuffled<T extends { key: string }>(items: T[], salt: string): T[] {
  const rank = (i: T) => createHash('sha256').update(`${salt}|${i.key}`).digest('hex');
  return [...items].sort((a, b) => (rank(a) < rank(b) ? -1 : 1));
}

/** The trial takes more relevant posts than their share, so that a bad reader shows on few posts. */
export function trialSet<T extends { key: string; relevant: boolean }>(unclear: T[], relevant = 12, irrelevant = 18): T[] {
  const ranked = shuffled(unclear, 'trial');
  return [...ranked.filter((i) => i.relevant).slice(0, relevant), ...ranked.filter((i) => !i.relevant).slice(0, irrelevant)];
}

/**
 * One judged post. `relevant` is the yardstick's verdict; `answers[run]` is null when the run got
 * no usable answer for the post, and missing when it never asked.
 */
export interface Read extends Judged {
  key: string;
  unclear: boolean;
  answers: Record<string, boolean | null>;
}

const share =
  (among: (r: Read) => boolean, which: (r: Read) => boolean): Metric =>
  (items) => {
    let all = 0;
    let some = 0;
    for (const item of items as Read[]) {
      if (!among(item)) continue;
      all += item.weight;
      if (which(item)) some += item.weight;
    }
    return some / all;
  };

const answered = (run: string) => (r: Read) => r.unclear && typeof r.answers[run] === 'boolean';

/** The share of the relevant unclear posts that the reader calls irrelevant. Posts without an answer don't count. */
export const missed = (run: string): Metric => share((r) => answered(run)(r) && r.relevant, (r) => !r.answers[run]);
/** The share of the irrelevant unclear posts that the reader calls relevant. */
export const falseAlarms = (run: string): Metric => share((r) => answered(run)(r) && !r.relevant, (r) => r.answers[run]!);
export const agreement = (run: string): Metric => share(answered(run), (r) => r.answers[run] === r.relevant);

/** Posts the reader calls relevant for each relevant one: 1 means its count is right, whichever posts it takes. */
export const calledPerRelevant = (run: string): Metric => (items) =>
  share(answered(run), (r) => r.answers[run]!)(items) / share(answered(run), (r) => r.relevant)(items);

/** Unweighted counts, for the sets that don't stand for a population. */
export function counts(items: Read[], run: string): { relevant: number; missed: number; irrelevant: number; falseAlarms: number; unusable: number } {
  const out = { relevant: 0, missed: 0, irrelevant: 0, falseAlarms: 0, unusable: 0 };
  for (const item of items) {
    const answer = item.answers[run];
    if (answer === undefined) continue;
    if (answer === null) out.unusable++;
    else if (item.relevant) {
      out.relevant++;
      if (!answer) out.missed++;
    } else {
      out.irrelevant++;
      if (answer) out.falseAlarms++;
    }
  }
  return out;
}

/** How many of the posts two runs both answered got the same verdict. */
export function sameVerdict(items: Read[], a: string, b: string): { same: number; of: number } {
  const both = items.filter((i) => typeof i.answers[a] === 'boolean' && typeof i.answers[b] === 'boolean');
  return { same: both.filter((i) => i.answers[a] === i.answers[b]).length, of: both.length };
}
