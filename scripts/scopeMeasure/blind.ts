/**
 * The posts a third reader judges without knowing what either model said: a file with number, channel and
 * text and nothing else, the key in another, and the table once the verdicts are filled in. In the
 * measurement of #151 that judge was a stronger model (Claude Opus 5.6), not a human: where a name here
 * says `person` or `hand`, the judge is meant.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { GroupablePost } from '../../src/server/db/scopeChecks.js';
import { checkWords, uniqueWords } from '../../src/server/scopeCheck/words.js';
import { blindBand, BLIND_BANDS, chance, type Probabilities } from './world.js';

export interface KeyEntry {
  number: number;
  postId: number;
  band: string;
  jev: number;
  reader: boolean | null;
}

export function writeBlind(dir: string, ids: number[], byId: Map<number, GroupablePost>, probabilities: Probabilities, verdicts: Map<number, boolean>) {
  fs.mkdirSync(dir, { recursive: true });
  const posts = ids.map((id, i) => `### ${i + 1}\nChannel: ${byId.get(id)!.channel}\n\n${byId.get(id)!.text}\n`);
  fs.writeFileSync(path.join(dir, 'posts.txt'), posts.join('\n'));
  const key: KeyEntry[] = ids.map((id, i) => ({ number: i + 1, postId: id, band: blindBand(probabilities.get(id)!), jev: probabilities.get(id)!, reader: verdicts.get(id) ?? null }));
  fs.writeFileSync(path.join(dir, 'key.json'), JSON.stringify(key, null, 1));
  // A filled-in file is never written over.
  const file = path.join(dir, 'verdicts.txt');
  if (!fs.existsSync(file)) fs.writeFileSync(file, ids.map((_, i) => `${i + 1} ?`).join('\n') + '\n');
}

export function parseVerdicts(text: string): Map<number, 'yes' | 'no' | 'unsure'> {
  const out = new Map<number, 'yes' | 'no' | 'unsure'>();
  for (const line of text.split('\n')) {
    const found = /^\s*(\d+)[\s:.)]+(yes|no|unsure)\s*$/i.exec(line);
    if (found) out.set(Number(found[1]), found[2]!.toLowerCase() as 'yes' | 'no' | 'unsure');
  }
  return out;
}

/** The numbers of a list that no verdict can be read for: not filled in yet, or mistyped. */
export const unjudged = (list: { number: number }[], verdicts: { has(number: number): boolean }): number[] => list.map((e) => e.number).filter((n) => !verdicts.has(n));

export interface BlindBandRow {
  band: string;
  /** How many posts of the collection are in the band. */
  of: number;
  judged: number;
  yes: number;
  unsure: number;
  /** Of the judged ones the judge was sure of, those each model agrees about. */
  sure: number;
  jevAgrees: number;
  readerJudged: number;
  readerAgrees: number;
  /** The share of "yes" among them by each, an unsure one counted half for the judge. */
  person: number;
  jev: number;
  reader: number;
}

export interface BlindScore {
  rows: BlindBandRow[];
  /** Matching posts of the whole collection: each share weighted by the size of its band. */
  person: number;
  jev: number;
  reader: number;
  missing: number;
}

export function scoreBlind(key: KeyEntry[], verdicts: Map<number, 'yes' | 'no' | 'unsure'>, probabilities: Probabilities): BlindScore {
  const size = (band: string) => [...probabilities.values()].filter((p) => blindBand(p) === band).length;
  const rows = BLIND_BANDS.flatMap(([band]): BlindBandRow[] => {
    const judged = key.filter((k) => k.band === band && verdicts.has(k.number));
    if (judged.length === 0) return [];
    const sure = judged.filter((k) => verdicts.get(k.number) !== 'unsure');
    const read = sure.filter((k) => k.reader !== null);
    const jevYes = (k: KeyEntry) => k.jev >= 0.5;
    const yes = judged.filter((k) => verdicts.get(k.number) === 'yes').length;
    const unsure = judged.length - sure.length;
    return [
      {
        band,
        of: size(band),
        judged: judged.length,
        yes,
        unsure,
        sure: sure.length,
        jevAgrees: sure.filter((k) => jevYes(k) === (verdicts.get(k.number) === 'yes')).length,
        readerJudged: read.length,
        readerAgrees: read.filter((k) => k.reader === (verdicts.get(k.number) === 'yes')).length,
        person: (yes + unsure / 2) / judged.length,
        jev: judged.filter(jevYes).length / judged.length,
        reader: judged.filter((k) => k.reader ?? jevYes(k)).length / judged.length,
      },
    ];
  });
  const weighted = (of: (r: BlindBandRow) => number) => Math.round(rows.reduce((n, r) => n + of(r) * r.of, 0));
  return { rows, person: weighted((r) => r.person), jev: weighted((r) => r.jev), reader: weighted((r) => r.reader), missing: unjudged(key, verdicts).length };
}

// The second list, for the band under 0.05: what a word search finds there, mixed with posts it doesn't find.

export const LOW_FOUND = 120;
const LOW_OTHERS = 20;

export interface LowEntry {
  number: number;
  postId: number;
  found: boolean;
}

export interface LowList {
  /** The posts of the band the search found in all, listed or not. */
  foundInBand: number;
  entries: LowEntry[];
}

/** The words of the question as a check would search them, and the ones a check was given. */
export const questionWords = (question: string, stored: string[]): string[] =>
  uniqueWords([...checkWords(question.split(/[^\p{L}\p{M}\p{N}\u200c]+/u)), ...stored], Infinity);

export function pickLow(band: number[], found: number[], without: Set<number>, seed: number): LowList {
  const at = (what: string) => (a: number, b: number) => chance(what, seed, a) - chance(what, seed, b);
  const inBand = new Set(band);
  const hits = new Set(found.filter((id) => inBand.has(id)));
  const listed = [...hits].filter((id) => !without.has(id)).sort(at('low-found')).slice(0, LOW_FOUND);
  const others = band.filter((id) => !hits.has(id) && !without.has(id)).sort(at('low-other')).slice(0, LOW_OTHERS);
  const entries = [...listed, ...others].sort(at('low-order')).map((postId, i) => ({ number: i + 1, postId, found: hits.has(postId) }));
  return { foundInBand: hits.size, entries };
}

export function writeBlindLow(dir: string, list: LowList, byId: Map<number, GroupablePost>) {
  fs.mkdirSync(dir, { recursive: true });
  const posts = list.entries.map((e) => `### ${e.number}\nPost ${e.postId}\n\n${byId.get(e.postId)!.text}\n`);
  fs.writeFileSync(path.join(dir, 'posts.txt'), [`The search found ${list.foundInBand} posts of this band.\n`, ...posts].join('\n'));
  fs.writeFileSync(path.join(dir, 'key.json'), JSON.stringify(list, null, 1));
  const file = path.join(dir, 'verdicts.txt');
  if (!fs.existsSync(file)) fs.writeFileSync(file, list.entries.map((e) => `${e.number} ?`).join('\n') + '\n');
}

export interface Hand {
  /** The posts of the band the judge says match, of both lists. */
  matches: number[];
  /** "Unsure" counts as no match. */
  unsure: number;
  foundInBand: number;
  listedFound: number;
  countedFound: number;
  /** The counted ones scaled up to every hit of the search. */
  scaledFound: number;
}

export function handOfBand(list: LowList, verdicts: Map<number, 'yes' | 'no' | 'unsure'>, blind: KeyEntry[], blindVerdicts: Map<number, 'yes' | 'no' | 'unsure'>): Hand {
  const low = blind.filter((k) => k.band === 'under 0.05');
  const listed = list.entries.filter((e) => e.found);
  const countedFound = listed.filter((e) => verdicts.get(e.number) === 'yes').length;
  return {
    matches: [...list.entries.filter((e) => verdicts.get(e.number) === 'yes').map((e) => e.postId), ...low.filter((k) => blindVerdicts.get(k.number) === 'yes').map((k) => k.postId)],
    unsure: list.entries.filter((e) => verdicts.get(e.number) === 'unsure').length + low.filter((k) => blindVerdicts.get(k.number) === 'unsure').length,
    foundInBand: list.foundInBand,
    listedFound: listed.length,
    countedFound,
    scaledFound: listed.length ? Math.round((countedFound * list.foundInBand) / listed.length) : 0,
  };
}
