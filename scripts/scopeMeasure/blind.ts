/**
 * The posts a person judges without knowing what either model said: a file with number, channel and
 * text and nothing else, the key in another, and the table once the verdicts are filled in.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { GroupablePost } from '../../src/server/db/scopeChecks.js';
import { blindBand, BLIND_BANDS, blindDraw, type Probabilities } from './world.js';

export interface KeyEntry {
  number: number;
  postId: number;
  band: string;
  jev: number;
  reader: boolean | null;
}

export const blindIds = (probabilities: Probabilities, seed: number): number[] => blindDraw(probabilities, seed);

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

export interface BlindBandRow {
  band: string;
  /** How many posts of the collection are in the band. */
  of: number;
  judged: number;
  yes: number;
  unsure: number;
  /** Of the judged ones the person was sure of, those each model agrees about. */
  sure: number;
  jevAgrees: number;
  readerJudged: number;
  readerAgrees: number;
  /** The share of "yes" among them by each, an unsure one counted half for the person. */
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
  return { rows, person: weighted((r) => r.person), jev: weighted((r) => r.jev), reader: weighted((r) => r.reader), missing: key.length - [...verdicts.keys()].filter((n) => n <= key.length).length };
}
