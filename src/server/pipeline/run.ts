import { getConfig } from '../config.js';
import * as db from '../db.js';
import * as tg from '../telegram.js';
import { Prefilter } from './prefilter.js';
import { judgeLevel, type GateChannel, type GateResult } from './expansionGate.js';
import { classifyWithJev, topicForProject, type JevInput, type JevTopic } from './jev.js';
import { NO_SURVIVORS_MESSAGE, corpusSettings, postKey, selectDigestCorpus } from './digestCorpus.js';
import { filterWithLlm } from './llmFilter.js';
import { writeDigest } from './writer.js';
import { cancelRun, createRun, openRunLedger } from './runLedger.js';
import { renderDigestHtml, type SourceInfo } from './renderer.js';
import { errorMessage, formatUtc, sleep } from '../util.js';
import type { Project } from '../db.js';
import type { Id, JevVerdict, PostRecord } from '../../shared/types.js';

interface Node {
  channel: tg.TgChannel;
  depth: number;
  discoveredVia: string | null;
}

export { cancelRun };

export interface StartRunResult {
  runId: Id;
}

export async function startRun(projectId: Id): Promise<StartRunResult> {
  const project = db.getProject(projectId);
  if (!project) throw new Error('Project not found.');
  if (project.seeds.length === 0) throw new Error('Add at least one seed channel before running.');

  const status = await tg.status();
  if (!status.authorized) throw new Error('Telegram is not connected. Finish the setup wizard first.');

  const cfg = getConfig();
  const runId = createRun(projectId, {
    planner: cfg.llm.plannerModel,
    filter: cfg.llm.filterModel,
    writer: cfg.llm.writerModel,
    jev: cfg.jev.model,
  });
  void execute(runId, project).catch((err) => {
    console.error(`[run ${runId}] crashed:`, err);
  });
  return { runId };
}

async function execute(runId: Id, project: Project): Promise<void> {
  const cfg = getConfig();
  const settings = project.settings;
  const ledger = openRunLedger(runId);
  const stats = ledger.stats;
  const prefilter = new Prefilter();

  const topic: JevTopic = topicForProject(project);

  let joins = 0;
  /** Channels whose posts have been read. */
  const read = new Set<string>();
  /** Channels discovered but not read yet (dedupes the expansion fan-out). */
  const queued = new Set<string>();
  const sinceUnix = Math.floor((Date.now() - settings.lookbackHours * 3600_000) / 1000);

  try {
    // ---------------------------------------------------------- seeds
    ledger.phase('resolve_seeds');
    let frontier: Node[] = [];
    for (const seed of project.seeds) {
      if (!seed.username) {
        ledger.event('log', 'warn', `Seed "${seed.title}" has no public username and was skipped.`);
        continue;
      }
      try {
        const channel = await tg.describeChannel(await tg.resolveChannel(seed.username));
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
        try {
          posts = await tg.fetchPosts(node.channel, { limit: settings.postsPerChannel, sinceUnix });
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
        await sleep(250);
      }

      if (ledger.cancelRequested()) break;

      // Pass B — Jev decides, per post, whether it belongs in this digest
      if (jevInputs.length > 0) {
        ledger.phase('jev');
        const outcome = await classifyWithJev(jevInputs, topic, {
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
      const gateResults = judgeLevel(gateInputs, cfg.crawl);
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
          if (joins >= cfg.telegram.maxJoinsPerRun) {
            ledger.expansionRefused(node, item, 'join cap reached');
            continue;
          }

          try {
            const similar = await tg.similarChannels(node.channel, settings.maxSimilarPerChannel);
            joins++;
            let added = 0;
            for (const candidate of similar) {
              db.addEdge(runId, node.channel.tgId, candidate.tgId);
              if (read.has(candidate.tgId) || queued.has(candidate.tgId)) continue;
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

    if (ledger.cancelRequested()) {
      ledger.cancelled();
      return;
    }

    // ---------------------------------------------------------- corpus
    const survivors: PostRecord[] = db.listPosts(runId, { stage: 'jev', limit: 5000 });
    if (survivors.length === 0) {
      throw new Error(NO_SURVIVORS_MESSAGE);
    }

    // ---------------------------------------------------------- digest corpus
    const selected = await selectDigestCorpus(
      { posts: survivors, channels: db.listChannels(runId), settings: corpusSettings(cfg) },
      {
        filter: (inputs, callbacks) =>
          filterWithLlm(inputs, topic, { reasoningEffort: settings.reasoningEffort, ...callbacks }),
        reporter: {
          filterStarted: () => ledger.phase('llm_filter'),
          event: (level, message, data) => ledger.event('llm', level, message, data),
          onBatch: ({ batch, total, kept }) =>
            ledger.event('llm', 'info', `Filter batch ${batch}/${total}: ${kept} kept`, { batch, total, kept }),
          onBatchError: ({ batch, total, error }) =>
            ledger.event('llm', 'warn', `Filter batch ${batch}/${total} failed: ${error}`, { batch, total }),
        },
      },
    );
    if (selected.filterUsed) {
      ledger.chargeChat(selected.calls, selected.usage);
      for (const { channelTgId, msgId, verdict } of selected.verdicts) {
        db.setLlmVerdict(runId, channelTgId, msgId, verdict);
      }
    }
    ledger.digestCorpusSelected(selected.corpus.length, { filterModelRan: selected.filterUsed });
    if (selected.filterUsed) ledger.checkpoint();

    // ---------------------------------------------------------- writer
    ledger.phase('write');
    const { selection: writerPosts, channels } = selected;

    const windowTo = new Date();
    const windowFrom = new Date(sinceUnix * 1000);
    const written = await writeDigest({
      reasoningEffort: settings.reasoningEffort,
      projectName: project.name,
      description: project.brief.description,
      topic: topic.topic,
      exclusions: topic.exclusions,
      language: settings.language || cfg.digest.language,
      windowFrom: formatUtc(windowFrom),
      windowTo: formatUtc(windowTo),
      channels,
      posts: writerPosts,
    });
    ledger.chargeChat(1, written.usage);
    ledger.writerSelection(writerPosts.length);
    ledger.event('llm', 'success', `Digest written by ${written.model}${written.repaired ? ' (after one repair round)' : ''}`, {
      model: written.model,
      posts: writerPosts.length,
      costUsd: written.usage.costUsd,
    });
    ledger.checkpoint();

    // ---------------------------------------------------------- render + store
    ledger.phase('render');
    const allPosts = db.listPosts(runId, { limit: 6000 });
    const sources = new Map<string, SourceInfo>();
    for (const post of allPosts) {
      sources.set(postKey(post), {
        url: post.url,
        channel: post.channelTitle ?? post.channelTgId,
        username: post.channelUsername ?? null,
        date: post.date,
        views: post.views,
        text: post.text,
      });
    }

    const meta = {
      projectName: project.name,
      topicStatement: topic.topic,
      windowFrom: formatUtc(windowFrom),
      windowTo: formatUtc(windowTo),
      channelsCount: stats.funnel.channelsFetched,
      postsConsidered: stats.funnel.postsFetched,
      postsInDigest: writerPosts.length,
      models: {
        writer: written.model,
        filter: stats.llmFilterUsed ? cfg.llm.filterModel : null,
        jev: cfg.jev.enabled ? cfg.jev.model : null,
      },
      costUsd: stats.cost.totalUsd,
      generatedAt: formatUtc(new Date()),
      depth: stats.depthReached,
    };

    const html = renderDigestHtml({ doc: written.doc, meta, sources });
    const digest = db.createDigest({
      projectId: project.id,
      runId,
      title: written.doc.title,
      subtitle: written.doc.subtitle,
      summary: written.doc.summary,
      html,
      doc: written.doc,
      meta,
    });

    ledger.done(digest.id);
  } catch (err) {
    const message = errorMessage(err);
    ledger.fail(message);
  } finally {
    ledger.release();
  }
}
