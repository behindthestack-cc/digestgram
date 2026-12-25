// Which selections and collections have origins (#162), and how the queries of a list of posts ask for them.

import { combinationOf } from '../../shared/madeFrom.js';
import type { Id } from '../../shared/types.js';
import { mergedNames, partsOf, topPartOf } from './merged.js';
import { selectionRecord, selectionSnapshot } from './selections.js';

export interface Origins {
  /** The short names, in their order. */
  names: string[];
  /** Whether they are the sides of a combined selection or the parts of a merged collection. */
  of: 'sides' | 'parts';
}

/** The origins that the posts of a selection can have, or null: no other selection has any. */
export function originsOfASelection(selectionId: Id): Origins | null {
  const combination = combinationOf(selectionSnapshot(selectionId));
  if (combination) return { names: combination.sides.map((s) => s.shortName), of: 'sides' };
  const collectionId = selectionRecord(selectionId)?.collectionId;
  return collectionId ? originsOfACollection(collectionId) : null;
}

export function originsOfACollection(collectionId: Id): Origins | null {
  const names = mergedNames(collectionId);
  return names ? { names, of: 'parts' } : null;
}

export interface OriginSql extends Origins {
  /** The places of a post's origins as text such as `0,1`, or NULL. It reads the post as `p`. */
  column: string;
}

/** The places of the parts that had a post of a merged collection. */
function partsColumn(collectionId: Id): string {
  const parts = partsOf(collectionId);
  const places = [...new Set(parts.filter((p) => p.parentId === null).map((p) => p.place))].sort((a, b) => a - b);
  const whens = [...topPartOf(parts)].map(([partId, top]) => `WHEN ${Number(partId)} THEN ${places.indexOf(top.place)}`);
  return `(SELECT group_concat(CASE o.part_id ${whens.join(' ')} END) FROM post_origins o WHERE o.post_id = p.id)`;
}

/**
 * The column of a list of a selection's posts, where the selection is `s`, or of a collection's.
 * `kept` says in the same query whether the selection holds the post: of a combined selection only
 * those posts have an origin.
 */
export function originSql(of: { selectionId: Id; kept: string } | { collectionId: Id }): OriginSql | null {
  if ('collectionId' in of) {
    const origins = originsOfACollection(of.collectionId);
    return origins ? { ...origins, column: partsColumn(of.collectionId) } : null;
  }
  const origins = originsOfASelection(of.selectionId);
  if (!origins) return null;
  if (origins.of === 'parts') return { ...origins, column: partsColumn(selectionRecord(of.selectionId)!.collectionId) };
  const column = `CASE WHEN ${of.kept} THEN (SELECT group_concat(c.path) FROM combined_sides c NOT INDEXED
    WHERE c.selection_id = s.id AND c.post_id = p.id AND c.state = 'kept' AND instr(c.path, '.') = 0) END`;
  return { ...origins, column };
}

/** A list asks this of every post, and there are few different values of the column. */
const read = new Map<string, number[]>();

/** The places that the column gives, each once, in their order. */
export function placesOf(column: unknown): number[] {
  if (typeof column !== 'string' || column === '') return [];
  let places = read.get(column);
  if (!places) {
    places = [...new Set(column.split(',').map(Number))].sort((a, b) => a - b);
    if (read.size > 1000) read.clear();
    read.set(column, places);
  }
  return places;
}
