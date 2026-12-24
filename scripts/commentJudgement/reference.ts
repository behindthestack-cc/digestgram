/**
 * The strong verdicts of earlier runs as what Jev is compared with. Comments are matched by their
 * post and number. Of several runs only the stable comments count: those about whose stance they all
 * say the same. What they say of hostility is taken from the first.
 */
import fs from 'node:fs';
import { keyOf } from './input.js';
import type { Stored } from './store.js';

export interface Reference {
  runs: { model: string; wording: number }[];
  /** How many comments it covers, of how many in the sample. */
  stable: number;
  of: number;
}

export class OtherSample extends Error {
  constructor(file: string) {
    super(`${file} holds the answers about another sample: its comments, posts or languages aren't those of this one.`);
  }
}

/** The stored answers with the reference in the strong model's place. */
export function againstReference(kept: Stored, files: string[]): { stored: Stored; reference: Reference } {
  const sample = (stored: Stored) => stored.comments.map((c) => `${keyOf(c)} ${c.lang}`).sort().join();
  const runs = files.map((file) => {
    if (!fs.existsSync(file)) throw new OtherSample(file);
    const run = JSON.parse(fs.readFileSync(file, 'utf8')) as Stored;
    if (run.format !== 1 || sample(run) !== sample(kept)) throw new OtherSample(file);
    return run;
  });
  const judge: Stored['judge'] = {};
  for (const comment of kept.comments) {
    const key = keyOf(comment);
    const said = runs.map((r) => r.judge[key]);
    const first = said[0];
    if (!first) continue;
    if (comment.postHasText && !(first.stance && said.every((v) => v?.stance === first.stance))) continue;
    judge[key] = first;
  }
  return {
    stored: { ...kept, judge, judgeModel: [...new Set(runs.map((r) => r.judgeModel))].join(', ') },
    reference: { runs: runs.map((r) => ({ model: r.judgeModel, wording: r.wording })), stable: Object.keys(judge).length, of: kept.comments.length },
  };
}
