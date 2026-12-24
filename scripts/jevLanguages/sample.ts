import { createHash } from 'node:crypto';
import { postLanguage } from '../../src/shared/postLanguage.js';
import type { JevVerdict, PostRecord } from '../../src/shared/types.js';
import { isWithoutAnswer } from '../../src/shared/verdicts.js';

export { postLanguage };

/** Which stored posts the Jev language measurement can use, and the sample it draws from them. */

export type SourcePost = Pick<PostRecord, 'channelTgId' | 'channelTitle' | 'msgId' | 'text' | 'prefilter' | 'jev'>;

export interface UsablePost {
  /** Unique over all projects. */
  key: string;
  projectId: string;
  channel: string;
  text: string;
  /** Jev's answer from the stored run. */
  stored: JevVerdict;
}

/** Each post once per project: runs of one project repeat posts, and the first run given wins. */
export function usablePosts(runs: { id: string; projectId: string }[], postsOf: (runId: string) => SourcePost[], language: string): UsablePost[] {
  const out = new Map<string, UsablePost>();
  for (const run of runs) {
    for (const p of postsOf(run.id)) {
      const key = `${run.projectId}|${p.channelTgId}:${p.msgId}`;
      if (out.has(key) || p.prefilter !== 'keep' || !p.jev || isWithoutAnswer(p.jev.reason)) continue;
      if (postLanguage(p.text) !== language) continue;
      out.set(key, { key, projectId: run.projectId, channel: p.channelTitle ?? p.channelTgId, text: p.text, stored: p.jev });
    }
  }
  return [...out.values()];
}

export const BINS = 10;

/** The tenth of the relevance scale a score falls into; 1 belongs to the last one. */
export const scoreBin = (relevance: number): number => Math.min(BINS - 1, Math.floor(relevance * BINS + 1e-9));

/**
 * `n` posts spread evenly over the relevance scores. A bin with too few posts is taken whole and the
 * others share the rest. The order is a hash of seed and key, so the sample doesn't depend on the
 * database's order, and a smaller sample with the same seed is part of a bigger one.
 */
export function drawSample<P extends Pick<UsablePost, 'key' | 'stored'>>(posts: P[], n: number, seed: number): P[] {
  const rank = (p: P) => createHash('sha256').update(`${seed}|${p.key}`).digest('hex');
  const ranked = posts.map((p) => ({ p, rank: rank(p) })).sort((a, b) => (a.rank < b.rank ? -1 : 1));
  const bins = Array.from({ length: BINS }, () => [] as typeof ranked);
  for (const r of ranked) bins[scoreBin(r.p.stored.relevance)]!.push(r);
  const taken: typeof ranked = [];
  for (let round = 0; taken.length < Math.min(n, posts.length); round++) {
    for (const bin of bins) if (bin[round] && taken.length < n) taken.push(bin[round]!);
  }
  // Mixed again: Jev reads the posts in batches, and a batch must not hold one score only.
  return taken.sort((a, b) => (a.rank < b.rank ? -1 : 1)).map((r) => r.p);
}
