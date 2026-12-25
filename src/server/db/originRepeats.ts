// What the prefilter's removal of repeats took from each origin of a selection of a merged collection
// (#162): it keeps one of several posts with the same text, whichever part that one is of.

import { hamming, normalizeText, PREFILTER_CODE_RULES, simhash } from '../pipeline/prefilter.js';
import type { OriginRepeats } from '../../shared/origin.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id } from '../../shared/types.js';
import { getDb, type Row } from '../sqlite.js';
import { originsOfACollection, originSql, placesOf } from './origins.js';
import { selectionRecord, selectionSnapshot } from './selections.js';

// A selection's verdicts never change once it is made (ADR 0003), and working this out reads every text.
const known = new Map<Id, OriginRepeats>();

function work(selectionId: Id, names: string[], column: string): OriginRepeats {
  const rows = (where: string) =>
    getDb()
      .prepare(
        `SELECT p.text, v.prefilter_reason AS reason, ${column} AS origin FROM selections s
         JOIN selection_posts v ON v.selection_id = s.id JOIN collection_posts p ON p.id = v.post_id
         WHERE s.id = ? AND ${where}`,
      )
      .all(selectionId) as Row[];
  const taken = names.map(() => 0);
  let unknown = 0;
  const dropped = rows("v.prefilter = 'drop' AND v.prefilter_reason IN ('duplicate', 'near_duplicate')");
  if (dropped.length === 0) return { taken, unknown };

  const stored = selectionSnapshot(selectionId)?.prefilter;
  const threshold = valueOf(stored?.nearDuplicateThreshold);
  const bits = valueOf(stored?.simhashBits) ?? PREFILTER_CODE_RULES.simhashBits;
  // The same number of differing bits as the prefilter allows; unknown where the rule isn't.
  const distance = threshold === undefined || bits !== 64 ? undefined : Math.max(0, Math.round((1 - threshold) * bits));
  const shingles = valueOf(stored?.shingles) ?? PREFILTER_CODE_RULES.shingles;

  const kept = rows("v.prefilter = 'keep'").map((r) => ({ text: normalizeText(r.text as string), places: placesOf(r.origin) }));
  const exact = new Map<string, number[]>();
  for (const post of kept) exact.set(post.text, [...(exact.get(post.text) ?? []), ...post.places]);
  const near = distance !== undefined && dropped.some((r) => r.reason === 'near_duplicate');
  const hashes = !near ? [] : kept.map((post) => ({ hash: simhash(post.text, shingles), places: post.places }));

  for (const r of dropped) {
    const text = normalizeText(r.text as string);
    const same = exact.get(text);
    let twins = same ? new Set(same) : null;
    if (r.reason === 'near_duplicate' && distance !== undefined) {
      const hash = simhash(text, shingles);
      for (const other of hashes) {
        if (hamming(hash, other.hash) > distance) continue;
        twins ??= new Set();
        for (const place of other.places) twins.add(place);
      }
    }
    if (!twins) unknown++;
    else for (const place of placesOf(r.origin)) if (!twins.has(place)) taken[place]!++;
  }
  return { taken, unknown };
}

/** Null for every selection but one of a merged collection that isn't combined. */
export function originRepeats(selectionId: Id): OriginRepeats | null {
  const record = selectionRecord(selectionId);
  const sql = originSql({ selectionId, kept: '1' });
  if (!record || sql?.of !== 'parts' || !originsOfACollection(record.collectionId)) return null;
  let found = known.get(selectionId);
  if (!found) {
    found = work(selectionId, sql.names, sql.column);
    if (record.status !== 'being_made') known.set(selectionId, found);
  }
  return found;
}
