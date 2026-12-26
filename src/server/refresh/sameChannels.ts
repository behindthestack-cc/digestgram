// “The same channels”: reads exactly the channels the old walk read, each once. No call for similar
// channels, no gate that leaves one out; depth, “found through” and edges are those of the old walk.

import * as db from '../db.js';
import type { WalkedChannel } from '../db/refresh.js';
import { Prefilter } from '../pipeline/prefilter.js';
import { judgeLevel } from '../pipeline/expansionGate.js';
import { postKey } from '../pipeline/digestCorpus.js';
import type { WalkLedger } from '../pipeline/walkLedger.js';
import type { TelegramPort, WalkClassify, WalkResult, WalkSettings } from '../pipeline/walk.js';
import { errorMessage } from '../util.js';
import type { Id, JevVerdict } from '../../shared/types.js';
import type { JevInput } from '../pipeline/jev.js';

export type OldChannel = Omit<WalkedChannel, 'status'>;

export const NO_PUBLIC_NAME = 'It has no public name, so Telegram can’t be asked for it again.';
export const OTHER_CHANNEL = 'Its public name belongs to another channel now.';

export async function readSameChannels(
  channels: OldChannel[],
  edges: { from: string; to: string }[],
  settings: WalkSettings,
  deps: {
    telegram: TelegramPort;
    classify: WalkClassify;
    selectionVerdict: (verdict: JevVerdict) => JevVerdict;
    pause: (ms: number) => Promise<unknown>;
    ledger: WalkLedger;
    runId: Id;
  },
): Promise<WalkResult> {
  const { telegram, classify, selectionVerdict, pause, ledger, runId } = deps;
  const collectionId = db.collectionOfRun(runId);
  const selectionId = db.selectionOfRun(runId);
  const prefilter = new Prefilter(settings.prefilter);
  const ids = new Set(channels.map((c) => c.tgId));
  for (const { from, to } of edges) if (ids.has(from) && ids.has(to)) db.addEdge(collectionId, from, to);

  ledger.phase('crawl');
  const depths = [...new Set(channels.map((c) => c.depth))].sort((a, b) => a - b);
  let readAny = false;
  for (const depth of depths) {
    if (ledger.cancelRequested()) break;
    ledger.levelStarted(depth);
    const level: { channel: OldChannel; fetched: number; kept: number }[] = [];
    const inputs: JevInput[] = [];
    for (const old of channels.filter((c) => c.depth === depth)) {
      if (ledger.cancelRequested()) break;
      const node = { channel: old, depth, discoveredVia: old.discoveredVia };
      ledger.discovered(node);
      let posts: db.NewPost[];
      const readAt = db.nowIso();
      try {
        if (!old.username) throw new Error(NO_PUBLIC_NAME);
        const channel = await telegram.resolveSeed(old.username);
        if (channel.tgId !== old.tgId) {
          // Its link would lead to the other channel.
          node.channel = { ...old, username: null };
          throw new Error(OTHER_CHANNEL);
        }
        // Its title and its number of subscribers may have changed since.
        node.channel = { ...old, title: channel.title, about: channel.about, participants: channel.participants };
        posts = await telegram.readPosts(channel, { limit: settings.postsPerChannel, sinceUnix: settings.sinceUnix });
      } catch (err) {
        ledger.readFailed(node, errorMessage(err));
        ledger.event('log', 'warn', `Could not read @${old.username ?? old.title}: ${errorMessage(err)}`);
        continue;
      }
      readAny = true;
      db.insertPosts(collectionId, posts);
      db.noteReading(collectionId, old.tgId, readAt, posts);
      let kept = 0;
      for (const { post, verdict } of prefilter.apply(posts)) {
        db.setPrefilterVerdict(selectionId, post.channelTgId, post.msgId, verdict.keep ? 'keep' : 'drop', verdict.reason);
        if (!verdict.keep) continue;
        kept++;
        inputs.push({ key: postKey(post), channel: node.channel.title, text: post.text });
      }
      level.push({ channel: node.channel, fetched: posts.length, kept });
      ledger.read(node, { postsFetched: posts.length, postsAfterPrefilter: kept });
      ledger.event('posts', 'info', `${node.channel.title}: ${posts.length} posts, ${kept} after prefilter`, { tgId: old.tgId, title: node.channel.title, fetched: posts.length, kept });
      ledger.checkpoint();
      await pause(250);
    }
    if (ledger.cancelRequested()) break;

    const verdicts = new Map<string, JevVerdict[]>();
    if (inputs.length > 0) {
      ledger.phase('jev');
      const outcome = await classify(inputs, {
        onBatch: ({ batch, total, posts }) => ledger.event('jev', 'info', `Jev batch ${batch}/${total}: ${posts} posts classified`, { batch, total, posts }),
        onBatchError: ({ batch, total, error }) => ledger.event('jev', 'warn', `Jev batch ${batch}/${total} failed: ${error}`, { batch, total }),
      });
      ledger.chargeJev(outcome.calls, outcome.usage);
      let jevKept = 0;
      for (const input of inputs) {
        const verdict = outcome.verdicts.get(input.key);
        if (!verdict) continue;
        const [channel, msg] = input.key.split(':');
        const selected = selectionVerdict(verdict);
        db.setJevVerdict(selectionId, channel!, Number(msg), selected);
        if (selected.keep) jevKept++;
        verdicts.set(channel!, [...(verdicts.get(channel!) ?? []), verdict]);
      }
      ledger.survived(jevKept);
      ledger.checkpoint();
    }
    // The gate is only asked for the channels' scores.
    const judged = judgeLevel(
      level.map(({ channel, fetched, kept }) => ({ tgId: channel.tgId, postsFetched: fetched, postsAfterPrefilter: kept, verdicts: verdicts.get(channel.tgId) ?? [] })),
      settings.gate,
    );
    level.forEach(({ channel }, i) => ledger.judgedAtLastLevel({ channel, depth, discoveredVia: channel.discoveredVia }, judged[i]!));
    ledger.checkpoint();
  }
  if (!readAny && !ledger.cancelRequested()) throw new Error('None of the channels could be read.');
  return { outcome: ledger.cancelRequested() ? 'cancelled' : 'ended' };
}
