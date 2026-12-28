import * as db from '../db.js';
import { Prefilter, type PrefilterRules } from '../filter/prefilter.js';
import { judgeLevel, type GateChannel, type GateConfig, type GateResult } from './expansionGate.js';
import { postKey } from './digestCorpus.js';
import type { WalkLedger } from './walkLedger.js';
import type { TgChannel, Joined } from '../telegram.js';
import type { ClassifyOptions, JevInput, JevOutcome } from '../filter/jev.js';
import { errorMessage } from '../util.js';
import { isWithoutAnswer } from '../../shared/verdicts.js';
import type { Id, JevVerdict } from '../../shared/types.js';

/**
 * The walk: a breadth-first reading of a bubble, level by level, from the project's
 * seeds down to its depth. Each level reads and prefilters the posts of every channel,
 * lets Jev classify what the prefilter kept, then judges the level with the expansion
 * gate and asks for the similar channels of each channel that passed.
 *
 * Each answer of Jev is judged twice. The walk's verdict (`classify`) decides the channel:
 * its score, the gate and the channel's stored counts. The selection's verdict
 * (`selectionVerdict`) is the one that is stored for the post and counted in the funnel.
 *
 * The walk never reads the global configuration and never imports the Telegram module
 * except as a type: everything it needs arrives through `settings` and `deps`.
 */

/** What the walk asks of Telegram. Channels travel as the Telegram module's own type. */
export interface TelegramPort {
  /** Resolve a seed's username, then describe the channel. */
  resolveSeed(username: string): Promise<TgChannel>;
  readPosts(channel: TgChannel, opts: { limit: number; sinceUnix: number }): Promise<db.NewPost[]>;
  similarChannels(channel: TgChannel, limit: number, opts?: { mayJoin: boolean; onJoined: (how: Joined) => void }): Promise<TgChannel[]>;
}

/** What the walk asks of Jev: the classifier's input, callbacks and the part of its outcome the walk reads. */
export type WalkClassify = (
  inputs: JevInput[],
  callbacks: Required<Pick<ClassifyOptions, 'onBatch' | 'onBatchError'>>,
) => Promise<Pick<JevOutcome, 'verdicts' | 'usage' | 'calls'>>;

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
  /** How many channels the walk may join. */
  maxJoinsPerRun: number;
  gate: GateConfig;
  prefilter: PrefilterRules;
}

export interface WalkDeps {
  telegram: TelegramPort;
  classify: WalkClassify;
  /** The selection's verdict on the answer behind a walk's verdict. Left out, it is the walk's. */
  selectionVerdict?: (verdict: JevVerdict) => JevVerdict;
  pause: (ms: number) => Promise<unknown>;
  ledger: WalkLedger;
  runId: Id;
}

export interface WalkResult {
  outcome: 'ended' | 'cancelled';
}

/** The run's line for each join that counts. */
const JOINED: Record<Joined, (name: string) => { level: 'info' | 'warn'; words: string }> = {
  joined: (name) => ({ level: 'info', words: `Joined ${name} to get its similar channels.` }),
  asked: (name) => ({ level: 'info', words: `Asked to join ${name}. Its admins have to approve it.` }),
  unknown: (name) => ({ level: 'warn', words: `May have joined ${name}: Telegram didn't answer the request.` }),
};

interface Node {
  channel: TgChannel;
  depth: number;
  discoveredVia: string | null;
}

export async function walkBubble(seeds: WalkSeed[], settings: WalkSettings, deps: WalkDeps): Promise<WalkResult> {
  const { telegram, classify, selectionVerdict = (v: JevVerdict) => v, pause, ledger, runId } = deps;
  const stats = ledger.stats;
  const collectionId = db.collectionOfRun(runId);
  const selectionId = db.selectionOfRun(runId);
  const prefilter = new Prefilter(settings.prefilter);

  let joins = 0;
  /** Posts so far that Jev was asked about, on all levels. */
  let asked = 0;
  /** Posts so far that Jev was asked about and gave no answer for. */
  let withoutAnswer = 0;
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
    const jevInputs: JevInput[] = [];

    // Pass A — read posts, run the deterministic prefilter
    for (const node of frontier) {
      if (ledger.cancelRequested()) break;
      if (read.has(node.channel.tgId)) continue;
      read.add(node.channel.tgId);

      let posts: db.NewPost[] = [];
      const readAt = db.nowIso();
      try {
        posts = await telegram.readPosts(node.channel, { limit: settings.postsPerChannel, sinceUnix: settings.sinceUnix });
      } catch (err) {
        ledger.readFailed(node, errorMessage(err));
        ledger.event('log', 'warn', `Could not read @${node.channel.username ?? node.channel.title}: ${errorMessage(err)}`);
        continue;
      }

      db.insertPosts(collectionId, posts);
      db.noteReading(collectionId, node.channel.tgId, readAt, posts);
      const results = prefilter.apply(posts);
      let kept = 0;
      for (const { post, verdict } of results) {
        db.setPrefilterVerdict(selectionId, post.channelTgId, post.msgId, verdict.keep ? 'keep' : 'drop', verdict.reason);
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
      asked += jevInputs.length;

      let jevKept = 0;
      for (const input of jevInputs) {
        const verdict = outcome.verdicts.get(input.key);
        if (!verdict) continue;
        const [channelTgId, msgId] = input.key.split(':');
        const selected = selectionVerdict(verdict);
        db.setJevVerdict(selectionId, channelTgId as string, Number(msgId), selected);
        const bucket = verdictsByChannel.get(channelTgId as string) ?? [];
        bucket.push(verdict);
        if (selected.keep) jevKept++;
        if (isWithoutAnswer(verdict.reason)) withoutAnswer++;
        verdictsByChannel.set(channelTgId as string, bucket);
      }

      ledger.survived(jevKept);
      // A post without an answer isn't a drop, so the message names them apart.
      const unanswered = withoutAnswer > 0 ? `, ${withoutAnswer} without an answer` : '';
      ledger.event('jev', 'success', `Jev kept ${stats.funnel.postsAfterJev} of ${asked} posts so far${unanswered}`, {
        kept: stats.funnel.postsAfterJev,
        considered: asked,
        costUsd: stats.cost.jevCostUsd,
        ...(withoutAnswer > 0 ? { withoutAnswer } : {}),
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
        try {
          const similar = await telegram.similarChannels(node.channel, settings.maxSimilarPerChannel, {
            mayJoin: joins < settings.maxJoinsPerRun,
            onJoined: (how) => {
              joins++;
              const line = JOINED[how](`@${node.channel.username}`);
              ledger.event('log', line.level, line.words);
            },
          });
          let added = 0;
          for (const candidate of similar) {
            db.addEdge(collectionId, node.channel.tgId, candidate.tgId);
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
