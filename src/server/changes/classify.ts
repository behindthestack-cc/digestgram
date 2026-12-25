// Every post of two collections into exactly one group (#163). The first is the earlier reading.
// Nothing is news that isn't: a post is new or no longer returned only where the other reading could
// have seen it.

import type { Reason } from '../../shared/changes.js';
import { whyNotGone, whyNotNew, type Dated, type WalkCoverage } from './coverage.js';

export interface StoredPost extends Dated {
  /** Its row. */
  id: number;
  text: string;
}

export interface Reading {
  walks: WalkCoverage[];
  posts: StoredPost[];
}

export interface Classified {
  /** Rows of the later collection. */
  new: number[];
  /** Pairs of rows: the earlier and the later collection's. */
  edited: [number, number][];
  same: [number, number][];
  /** Rows of the earlier collection. */
  gone: number[];
  notComparable: { earlier: Map<number, Reason>; later: Map<number, Reason> };
}

const keyOf = (p: StoredPost) => `${p.channel}:${p.msgId}`;

export function classify(earlier: Reading, later: Reading): Classified {
  const found: Classified = { new: [], edited: [], same: [], gone: [], notComparable: { earlier: new Map(), later: new Map() } };
  const before = new Map(earlier.posts.map((p) => [keyOf(p), p]));
  const inLater = new Set<number>();

  for (const post of later.posts) {
    const known = before.get(keyOf(post));
    if (known) {
      inLater.add(known.id);
      (known.text === post.text ? found.same : found.edited).push([known.id, post.id]);
      continue;
    }
    const why = whyNotNew(earlier.walks, post);
    if (why === null) found.new.push(post.id);
    else found.notComparable.later.set(post.id, why);
  }

  for (const post of earlier.posts) {
    if (inLater.has(post.id)) continue;
    const why = whyNotGone(later.walks, post);
    if (why === null) found.gone.push(post.id);
    else found.notComparable.earlier.set(post.id, why);
  }
  return found;
}
