// What a combined selection records (#160): the operation and each side with all that is needed to
// say what it was, when it is gone. Its criteria, thresholds and filter settings are unknown.

import { holdsSentence, formula, type Combination, type CombineOperation, type CombinedSideRecord } from '../../shared/combine.js';
import { unknown, type SelectionSnapshot } from '../snapshot.js';
import { recorded } from '../snapshot.js';
import type { SidePost } from '../db/combined.js';
import { keyOf } from '../db/combined.js';
import { getDb } from '../db.js';
import { shortened } from '../../shared/words.js';
import type { Id } from '../../shared/types.js';
import { collectionCalled, madeByOf, type SideRow } from './sides.js';

export function combinationRecord(
  operation: CombineOperation,
  sides: [SideRow, SideRow],
  names: [string, string],
  posts: [Map<string, SidePost>, Map<string, SidePost>],
  targetId: Id,
  kept: Set<string>,
): Combination {
  const record = sides.map((side, i): CombinedSideRecord => {
    const said = [...posts[i]!.values()];
    return {
      id: side.id,
      name: side.name,
      shortName: names[i]!,
      collection: { id: side.collectionId, name: collectionCalled(side.collectionId) },
      kept: said.filter((p) => p.state === 'kept').length,
      unanswered: said.filter((p) => p.state === 'unanswered').length,
      neverHad: [...kept].filter((k) => !posts[i]!.has(k)).length,
      incomplete: side.status !== 'finished',
      madeBy: madeByOf(side.snapshot),
    };
  });
  return { operation, sides: record as Combination['sides'] };
}

/** The posts of a collection that the combined selection keeps, by channel and message number. */
export function keptKeys(collectionId: Id, keeps: (key: string) => boolean): Set<string> {
  const rows = getDb().prepare('SELECT channel_tg_id, msg_id FROM collection_posts WHERE collection_id = ?').all(collectionId) as {
    channel_tg_id: string;
    msg_id: number;
  }[];
  return new Set(rows.map((r) => keyOf(r.channel_tg_id, Number(r.msg_id))).filter(keeps));
}

export function snapshotOf(combination: Combination): SelectionSnapshot {
  const nothing = <K extends object>(keys: (keyof K)[]) => Object.fromEntries(keys.map((k) => [k, unknown])) as unknown as K;
  return {
    version: 4,
    criteria: { topicStatement: unknown, coverage: unknown, filterRules: unknown },
    thresholds: { relevanceThreshold: unknown, minSignal: unknown },
    dropKinds: unknown,
    wording: unknown,
    startedFrom: recorded(combination),
    prefilter: nothing<SelectionSnapshot['prefilter']>([
      'minTextLength', 'minViews', 'dropForwards', 'dropLinkOnly', 'dropAdPatterns', 'adPatterns', 'nearDuplicateThreshold',
      'languages', 'linkOnlyMinLetters', 'scriptMinLetters', 'scriptMinShare', 'simhashBits', 'shingles', 'languageScripts',
    ]),
    jev: nothing<SelectionSnapshot['jev']>(['enabled', 'model', 'maxCharsPerPost', 'maxPostsPerRequest', 'maxCharsPerRequest', 'askKind']),
  };
}

/** The name of a combined selection that the user didn't name. */
export const madeName = (c: Combination): string => shortened(formula(c), 120) || shortened(holdsSentence(c), 120);
