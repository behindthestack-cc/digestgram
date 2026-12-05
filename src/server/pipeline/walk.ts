import * as db from '../db.js';
import { Prefilter } from './prefilter.js';
import { judgeLevel, type GateChannel, type GateConfig, type GateResult } from './expansionGate.js';
import { postKey } from './digestCorpus.js';
import type { RunLedger } from './runLedger.js';
import type { TgChannel } from '../telegram.js';
import type { Usage } from '../llm.js';
import { errorMessage } from '../util.js';
import type { Id, JevVerdict } from '../../shared/types.js';

/**
 * The walk: a breadth-first reading of a bubble, level by level, from the project's
 * seeds down to its depth. Each level reads and prefilters the posts of every channel,
 * lets Jev classify what the prefilter kept, then judges the level with the expansion
 * gate and asks for the similar channels of each channel that passed.
 *
 * The walk never reads the global configuration and never imports the Telegram module
 * except as a type: everything it needs arrives through `settings` and `deps`.
 */

/** What the walk asks of Telegram. Channels travel as the Telegram module's own type. */
export interface TelegramPort {
  /** Resolve a seed's username, then describe the channel. */
  resolveSeed(username: string): Promise<TgChannel>;
  readPosts(channel: TgChannel, opts: { limit: number; sinceUnix: number }): Promise<db.NewPost[]>;
  similarChannels(channel: TgChannel, limit: number): Promise<TgChannel[]>;
}

/** A post the walk hands to Jev. */
export interface WalkJevInput {
  key: string;
  channel: string;
  text: string;
}

export interface WalkJevOutcome {
  verdicts: Map<string, JevVerdict>;
  usage: Usage;
  calls: number;
}

export interface WalkJevCallbacks {
  onBatch: (info: { batch: number; total: number; posts: number }) => void;
  onBatchError: (info: { batch: number; total: number; error: string }) => void;
}

export type WalkClassify = (inputs: WalkJevInput[], callbacks: WalkJevCallbacks) => Promise<WalkJevOutcome>;

export interface WalkSeed {
  title: string;
  username: string | null;
}

export interface WalkSettings {
  /** Lookback start, in unix seconds. */
  sinceUnix: number;
  depth: number;
  postsPerChannel: number;
  maxSimilarPerChannel: number;
  maxChannelsTotal: number;
  /** How many channels the walk may expand. */
  maxJoinsPerRun: number;
  gate: GateConfig;
}

export interface WalkDeps {
  telegram: TelegramPort;
  classify: WalkClassify;
  pause: (ms: number) => Promise<unknown>;
  ledger: RunLedger;
  runId: Id;
}

export interface WalkResult {
  outcome: 'ended' | 'cancelled';
}

interface Node {
  channel: TgChannel;
  depth: number;
  discoveredVia: string | null;
}

export async function walkBubble(seeds: WalkSeed[], settings: WalkSettings, deps: WalkDeps): Promise<WalkResult> {
  const { telegram, classify, pause, ledger, runId } = deps;
  const stats = ledger.stats;
  const prefilter = new Prefilter();

  let joins = 0;
  /** Channels whose posts have been read. */
  const read = new Set<string>();
  /** Channels discovered but not read yet (dedupes the expansion fan-out). */
  const queued = new Set<string>();

  // ---------------------------------------------------------- seeds
  ledger.phase('resolve_seeds');
  let frontier: Node[] = [];
  for (const seed of seeds) {
    if (!seed.username) {
      ledger.event('log', 'warn', `Seed "${seed.title}" has no public username and was skipped.`);
      continue;
    }
    try {
      const channel = await telegram.resolveSeed(seed.username);
      frontier.push({ channel, depth: 0, discoveredVia: null });
      ledger.discovered(frontier[frontier.length - 1] as Node);
    } catch (err) {
      ledger.event('log', 'warn', `Seed @${seed.username} could not be resolved: ${errorMessage(err)}`);
    }
  }
  if (frontier.length === 0) throw new Error('None of the seed channels could be resolved.');
  ledger.checkpoint();

  // ---------------------------------------------------------- walk
  for (let depth = 0; depth <= settings.depth && frontier.length > 0; depth++) {
    if (ledger.cancelRequested()) break;
    ledger.phase('crawl');
    ledger.levelStarted(depth);
    ledger.event('log', 'info', `Depth ${depth}: ${frontier.length} channel(s) to read.`);

    const level: { node: Node; postsFetched: number; postsAfterPrefilter: number }[] = [];
    const verdictsByChannel = new Map<string, JevVerdict[]>();
    const jevInputs: WalkJevInput[] = [];

    // Pass A — read posts, run the deterministic prefilter
    for (const node of frontier) {
      if (ledger.cancelRequested()) break;
      if (read.has(node.channel.tgId)) continue;
      read.add(node.channel.tgId);

      let posts: db.NewPost[] = [];
      try {
        posts = await telegram.readPosts(node.channel, { limit: settings.postsPerChannel, sinceUnix: settings.sinceUnix });
      } catch (err) {
        ledger.readFailed(node, errorMessage(err));
        ledger.event('log', 'warn', `Could not read @${node.channel.username ?? node.channel.title}: ${errorMessage(err)}`);
        continue;
      }

      db.insertPosts(runId, posts);
      const results = prefilter.apply(posts);
      let kept = 0;
      for (const { post, verdict } of results) {
        db.setPrefilterVerdict(runId, post.channelTgId, post.msgId, verdict.keep ? 'keep' : 'drop', verdict.reason);
        if (!verdict.keep) continue;
        kept++;
        const key = postKey(post);
        jevInputs.push({ key, channel: node.channel.title, text: post.text });
      }

      level.push({ node, postsFetched: posts.length, postsAfterPrefilter: kept });
      ledger.read(node, { postsFetched: posts.length, postsAfterPrefilter: kept });
      ledger.event('posts', 'info', `${node.channel.title}: ${posts.length} posts, ${kept} after prefilter`, {
        tgId: node.channel.tgId,
        title: node.channel.title,
        fetched: posts.length,
        kept,
      });
      ledger.checkpoint();
      await pause(250);
    }

    if (ledger.cancelRequested()) break;

    // Pass B — Jev decides, per post, whether it belongs in this digest
    if (jevInputs.length > 0) {
      ledger.phase('jev');
      const outcome = await classify(jevInputs, {
        onBatch: ({ batch, total, posts }) =>
          ledger.event('jev', 'info', `Jev batch ${batch}/${total}: ${posts} posts classified`, { batch, total, posts }),
        onBatchError: ({ batch, total, error }) =>
          ledger.event('jev', 'warn', `Jev batch ${batch}/${total} failed: ${error}`, { batch, total }),
      });
      ledger.chargeJev(outcome.calls, outcome.usage);

      let jevKept = 0;
      for (const input of jevInputs) {
        const verdict = outcome.verdicts.get(input.key);
        if (!verdict) continue;
        const [channelTgId, msgId] = input.key.split(':');
        db.setJevVerdict(runId, channelTgId as string, Number(msgId), verdict);
        const bucket = verdictsByChannel.get(channelTgId as string) ?? [];
        bucket.push(verdict);
        if (verdict.keep) jevKept++;
        verdictsByChannel.set(channelTgId as string, bucket);
      }

      ledger.survived(jevKept);
      ledger.event('jev', 'success', `Jev kept ${stats.funnel.postsAfterJev} of ${jevInputs.length} posts so far`, {
        kept: stats.funnel.postsAfterJev,
        considered: jevInputs.length,
        costUsd: stats.cost.jevCostUsd,
      });
      ledger.checkpoint();
    }

    if (ledger.cancelRequested()) break;

    const gateInputs: GateChannel[] = level.map(({ node, postsFetched, postsAfterPrefilter }) => ({
      tgId: node.channel.tgId,
      postsFetched,
      postsAfterPrefilter,
      verdicts: verdictsByChannel.get(node.channel.tgId) ?? [],
    }));
    const gateResults = judgeLevel(gateInputs, settings.gate);
    // judgeLevel answers in input order; pair each result with its node.
    const judged: { node: Node; item: GateResult }[] = level.map(({ node }, i) => {
      const item = gateResults[i];
      if (!item) throw new Error(`Expansion gate returned no result for ${node.channel.tgId}`);
      return { node, item };
    });

    // Pass C — only channels that survived the gate get their similar channels pulled
    const nextFrontier: Node[] = [];
    if (depth < settings.depth) {
      for (const { node, item } of judged) {
        if (ledger.cancelRequested()) break;
        if (!item.expand) {
          ledger.gatedOut(node, item);
          continue;
        }
        if (!node.channel.username) {
          ledger.expansionRefused(node, item, 'no public username');
          continue;
        }
        if (joins >= settings.maxJoinsPerRun) {
          ledger.expansionRefused(node, item, 'join cap reached');
          continue;
        }

        try {
          const similar = await telegram.similarChannels(node.channel, settings.maxSimilarPerChannel);
          // Counts every successful similar-channels request, not every real join (issue #4).
          joins++;
          let added = 0;
          for (const candidate of similar) {
            db.addEdge(runId, node.channel.tgId, candidate.tgId);
            if (read.has(candidate.tgId) || queued.has(candidate.tgId)) continue;
            // The ledger's live count of channels discovered: it counts discoveries the way
            // the funnel does (a duplicate seed counts twice), so the cap triggers at the same point.
            if (stats.funnel.channelsDiscovered >= settings.maxChannelsTotal) continue;
            queued.add(candidate.tgId);
            added++;
            const child: Node = { channel: candidate, depth: depth + 1, discoveredVia: node.channel.tgId };
            nextFrontier.push(child);
            ledger.discovered(child);
          }
          ledger.expanded(node, item);
          ledger.event('expand', 'info', `${node.channel.title} → ${added} new similar channel(s)`, {
            tgId: node.channel.tgId,
            title: node.channel.title,
            added,
            suggested: similar.length,
            score: item.score,
          });
        } catch (err) {
          ledger.expansionRefused(node, item, errorMessage(err));
          ledger.event('log', 'warn', `No similar channels for ${node.channel.title}: ${errorMessage(err)}`);
        }
        ledger.checkpoint();
      }
    } else {
      for (const { node, item } of judged) {
        ledger.judgedAtLastLevel(node, item);
      }
    }

    frontier = nextFrontier;
    ledger.checkpoint();
  }

  return { outcome: ledger.cancelRequested() ? 'cancelled' : 'ended' };
}
