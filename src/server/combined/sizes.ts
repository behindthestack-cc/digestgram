// The sizes of every choice, worked out from the two sides alone, by channel and message number:
// no merge and no request (#160).

import { COMBINE_OPERATIONS, isIn, type CombineOperation, type SideState } from '../../shared/combine.js';
import type { SidePost } from '../db/combined.js';

export interface Sizes {
  sizes: Record<CombineOperation, number>;
  /** The kept posts of the two: only the first's, both's, only the second's. */
  overlap: { onlyFirst: number; both: number; onlySecond: number };
  /** Of each side: its posts without an answer, and the kept posts of the other that its collection never had. */
  unanswered: [number, number];
  neverInOther: [number, number];
  /** Of those only the first kept, the second has no answer for so many; and the other way round. */
  unansweredInOther: [number, number];
  /** Posts both collections have with different texts. */
  edited: number;
}

export function sizesOf(a: Map<string, SidePost>, b: Map<string, SidePost>): Sizes {
  const out: Sizes = {
    sizes: Object.fromEntries(COMBINE_OPERATIONS.map((o) => [o, 0])) as Sizes['sizes'],
    overlap: { onlyFirst: 0, both: 0, onlySecond: 0 },
    unanswered: [0, 0],
    neverInOther: [0, 0],
    unansweredInOther: [0, 0],
    edited: 0,
  };
  const count = (first: SidePost | undefined, second: SidePost | undefined) => {
    const x: SideState = first?.state ?? 'never';
    const y: SideState = second?.state ?? 'never';
    for (const o of COMBINE_OPERATIONS) if (isIn(o, x, y)) out.sizes[o]++;
    if (x === 'unanswered') out.unanswered[0]++;
    if (y === 'unanswered') out.unanswered[1]++;
    if (x === 'kept' && y === 'never') out.neverInOther[1]++;
    if (y === 'kept' && x === 'never') out.neverInOther[0]++;
    if (x === 'kept' && y === 'kept') out.overlap.both++;
    else if (x === 'kept') {
      out.overlap.onlyFirst++;
      if (y === 'unanswered') out.unansweredInOther[1]++;
    } else if (y === 'kept') {
      out.overlap.onlySecond++;
      if (x === 'unanswered') out.unansweredInOther[0]++;
    }
    if (first && second && first.text !== second.text) out.edited++;
  };
  for (const [key, first] of a) count(first, b.get(key));
  for (const [key, second] of b) if (!a.has(key)) count(undefined, second);
  return out;
}
