import { emptyChannelStats } from '../db.js';
import type { AppConfig } from '../config.js';
import type { ChannelStats, JevVerdict } from '../../shared/types.js';

/** The three crawl knobs the expansion gate reads. */
export type GateConfig = Pick<AppConfig['crawl'], 'expandMinKeptPosts' | 'expandMinChannelScore' | 'gateSamplePosts'>;

/** One channel whose posts were read at this level. */
export interface GateChannel {
  tgId: string;
  postsFetched: number;
  postsAfterPrefilter: number;
  /** Jev verdicts in Jev-input order: the gate sample and the float sums depend on it. */
  verdicts: JevVerdict[];
}

export type GateResult =
  | { tgId: string; stats: ChannelStats; score: number; expand: true }
  | { tgId: string; stats: ChannelStats; score: number; expand: false; reason: string };

/**
 * Channel score in 0..1: how relevant and how signal-rich its posts are, with a
 * saturation term so a channel that only posted twice cannot score like a busy one.
 */
function scoreChannel(stats: ChannelStats, minSurviving: number): number {
  const saturation = Math.min(1, stats.postsAfterJev / Math.max(1, minSurviving * 2));
  return Math.round((0.5 * stats.meanRelevance + 0.3 * stats.meanSignal + 0.2 * saturation) * 1000) / 1000;
}

/**
 * The expansion gate: decide, for every channel read at one level, whether the walk
 * may ask Telegram for its similar channels. Depth-free and pure; results come back
 * in input order. A level where no post passed the prefilter gates out every channel.
 */
export function judgeLevel(channels: GateChannel[], gate: GateConfig): GateResult[] {
  const levelClassified = channels.some((c) => c.postsAfterPrefilter > 0);
  return channels.map((channel) => {
    const stats = emptyChannelStats();
    stats.postsFetched = channel.postsFetched;
    stats.postsAfterPrefilter = channel.postsAfterPrefilter;

    if (levelClassified) {
      const verdicts = channel.verdicts;
      if (verdicts.length > 0) {
        const sample = verdicts.slice(0, Math.min(verdicts.length, Math.max(1, gate.gateSamplePosts)));
        stats.meanRelevance = sample.map((x) => x.relevance).reduce((a, b) => a + b, 0) / sample.length;
        stats.meanSignal = sample.map((x) => x.signal).reduce((a, b) => a + b, 0) / sample.length;
        stats.postsAfterJev = verdicts.filter((x) => x.keep).length;
      }
      stats.keptRatio = stats.postsFetched > 0 ? stats.postsAfterJev / stats.postsFetched : 0;
    }
    const score = levelClassified ? scoreChannel(stats, gate.expandMinKeptPosts) : 0;

    const passed =
      levelClassified && stats.postsAfterJev >= gate.expandMinKeptPosts && score >= gate.expandMinChannelScore;
    if (passed) return { tgId: channel.tgId, stats, score, expand: true as const };
    return {
      tgId: channel.tgId,
      stats,
      score,
      expand: false as const,
      reason:
        stats.postsAfterJev < gate.expandMinKeptPosts
          ? `only ${stats.postsAfterJev} surviving post(s), needs ${gate.expandMinKeptPosts}`
          : `score ${score} below ${gate.expandMinChannelScore}`,
    };
  });
}
