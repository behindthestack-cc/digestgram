// How many posts of each side of a combined selection a digest's writer had before it, and cited
// (#162), counted by code.

import { originsOfSelection } from '../db/combined.js';
import { originsOfASelection } from '../db/origins.js';
import { postKey } from './digestCorpus.js';
import { citedKeys } from '../db/cited.js';
import type { DigestOriginCounts } from '../../shared/origin.js';
import type { DigestDoc, Id, PostRecord } from '../../shared/types.js';

/** Posts by their keys: those the readers read, those the writer had in full or as gists, those cited. */
export interface DigestInput {
  read: string[];
  full: string[];
  gists: string[];
  cited: string[];
}

export function digestOrigins(sides: number, placesOf: Map<string, number[]>, input: DigestInput): DigestOriginCounts[] {
  const read = new Set(input.read);
  const full = new Set(input.full);
  const gists = new Set(input.gists);
  const cited = new Set(input.cited);
  return Array.from({ length: sides }, (_, side) => {
    const own = [...placesOf].filter(([, places]) => places.includes(side)).map(([key]) => key);
    const of = (keys: Set<string>) => own.filter((key) => keys.has(key)).length;
    return {
      full: of(full),
      gists: of(gists),
      leftOut: of(read) - of(full) - of(gists),
      unread: own.length - of(read),
      cited: of(cited),
    };
  });
}

/** What the digest's record keeps; nothing for any selection but a combined one. */
export function digestOriginRecord(
  selectionId: Id,
  kept: PostRecord[],
  input: Omit<DigestInput, 'cited'>,
  doc: DigestDoc,
): { origins?: { names: string[]; posts: DigestOriginCounts[] } } {
  const origins = originsOfASelection(selectionId);
  if (origins?.of !== 'sides') return {};
  const of = originsOfSelection(selectionId, kept.map((p) => p.id!));
  const places = new Map(kept.map((p) => [postKey(p), (of.get(p.id!)?.names ?? []).map((n) => origins.names.indexOf(n))]));
  const { keys, links } = citedKeys(doc);
  const cited = kept.filter((p) => keys.has(postKey(p)) || links.has(p.url)).map(postKey);
  return { origins: { names: origins.names, posts: digestOrigins(origins.names.length, places, { ...input, cited }) } };
}
