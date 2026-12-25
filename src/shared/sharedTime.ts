// How much of the time that collections cover they cover together.

import { LIMITS } from './warnings.js';

/** The time one walk covers, in unix seconds; `from` is null when its window wasn't recorded. */
export interface Span {
  from: number | null;
  to: number;
}

/**
 * The time all parts cover, divided by the time any of them covers; null when a start is unknown. A
 * part that was itself merged has a span for each walk in it, and covers nothing between them.
 */
export function sharedTime(parts: Span[][]): number | null {
  if (parts.flat().some((s) => s.from === null)) return null;
  const known = parts as { from: number; to: number }[][];
  const edges = [...new Set(known.flat().flatMap((s) => [s.from, s.to]))].sort((a, b) => a - b);
  let all = 0;
  let any = 0;
  edges.slice(1).forEach((end, i) => {
    const start = edges[i]!;
    const covering = known.filter((spans) => spans.some((s) => s.from <= start && s.to >= end)).length;
    if (covering > 0) any += end - start;
    if (covering === parts.length) all += end - start;
  });
  return any === 0 ? null : all / any;
}

export const isUneven = (share: number | null): boolean => share !== null && share < LIMITS.sharedTimeShare;
