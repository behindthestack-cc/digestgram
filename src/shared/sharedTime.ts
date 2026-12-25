// How much of the time that collections cover they cover together.

import { MIN_SHARED_TIME } from './merge.js';

export interface Covered {
  from: number | null;
  to: number;
}

/** The time all of them cover, divided by the time any of them covers; null when a start is unknown. */
export function sharedTime(parts: Covered[]): number | null {
  if (parts.some((p) => p.from === null)) return null;
  const spans = parts.map((p) => [p.from!, p.to] as const).sort((a, b) => a[0] - b[0]);
  const all = Math.max(0, Math.min(...spans.map((s) => s[1])) - Math.max(...spans.map((s) => s[0])));
  let any = 0;
  let end = -Infinity;
  for (const [from, to] of spans) {
    any += Math.max(0, to - Math.max(from, end));
    end = Math.max(end, to);
  }
  return any === 0 ? null : all / any;
}

export const isUneven = (share: number | null): boolean => share !== null && share < MIN_SHARED_TIME;
