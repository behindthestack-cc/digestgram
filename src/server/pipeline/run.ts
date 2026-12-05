import { getConfig } from '../config.js';
import * as db from '../db.js';
import { publish } from '../events.js';
import * as tg from '../telegram.js';
import { Prefilter } from './prefilter.js';
import { judgeLevel, type GateChannel, type GateResult } from './expansionGate.js';
import { classifyWithJev, topicForProject, type JevInput, type JevTopic } from './jev.js';
import { selectDigestCorpus } from './digestCorpus.js';
import { filterWithLlm } from './llmFilter.js';
import { writeDigest } from './writer.js';
import { renderDigestHtml, type SourceInfo } from './renderer.js';
import { errorMessage, formatUsd, sleep } from '../util.js';
import type { Project } from '../db.js';
import type { ChannelRecord, Id, JevVerdict, PostRecord, RunPhase, RunStats } from '../../shared/types.js';

interface Node {
  channel: tg.TgChannel;
  depth: number;
  discoveredVia: string | null;
}

const PHASE_LABEL: Record<RunPhase, string> = {
  queued: 'Queued',
  resolve_seeds: 'Resolving seed channels',
  crawl: 'Walking the bubble',
  jev: 'Classifying posts with Jev',
  llm_filter: 'Filtering with a language model',
  write: 'Writing the digest',
  render: 'Rendering the document',
  done: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

const cancelledRuns = new Set<Id>();

export function cancelRun(runId: Id): void {
  cancelledRuns.add(runId);
}

function postKey(channelTgId: string, msgId: number): string {
  return `${channelTgId}:${msgId}`;
}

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
  const stats = db.emptyStats();
  stats.models = {
    planner: cfg.llm.plannerModel,
    filter: cfg.llm.filterModel,
    writer: cfg.llm.writerModel,
    jev: cfg.jev.model,
  };
  const runId = db.createRun(projectId, stats);
  void execute(runId, project).catch((err) => {
    console.error(`[run ${runId}] crashed:`, err);
  });
  return { runId };
}

async function execute(runId: Id, project: Project): Promise<void> {
  const cfg = getConfig();
  const settings = project.settings;
  const stats: RunStats = db.getRun(runId)?.stats ?? db.emptyStats();
  const startedAt = Date.now();
  const prefilter = new Prefilter();

  const persist = () => db.updateRun(runId, { stats });
  const emit = (
    type: Parameters<typeof publish>[1]['type'],
    level: Parameters<typeof publish>[1]['level'],
    message: string,
    data?: Record<string, unknown>,
  ) => publish(runId, { type, level, message, data });
  const setPhase = (phase: RunPhase) => {
    db.updateRun(runId, { phase });
    emit('phase', 'info', PHASE_LABEL[phase], { phase });
  };
  const cancelled = () => cancelledRuns.has(runId);

  const topic: JevTopic = topicForProject(project);

  let joins = 0;
  /** Channels whose posts have been read. */
  const read = new Set<string>();
  /** Channels discovered but not read yet (dedupes the expansion fan-out). */
  const queued = new Set<string>();
  const sinceUnix = Math.floor((Date.now() - settings.lookbackHours * 3600_000) / 1000);

  const saveChannel = (node: Node, patch: Partial<ChannelRecord> & { status: ChannelRecord['status'] }) => {
    const record: ChannelRecord = {
      tgId: node.channel.tgId,
      username: node.channel.username,
      title: node.channel.title,
      about: node.channel.about,
      participants: node.channel.participants,
      depth: node.depth,
      discoveredVia: node.discoveredVia,
      status: patch.status,
      score: patch.score ?? null,
      reason: patch.reason ?? null,
      stats: patch.stats ?? db.emptyChannelStats(),
    };
    db.upsertChannel(runId, record);
    emit('channel', 'info', `${record.title} — ${record.status}`, {
      tgId: record.tgId,
      title: record.title,
      username: record.username,
      depth: record.depth,
      status: record.status,
      score: record.score,
      reason: record.reason,
      stats: record.stats,
      participants: record.participants,
    });
  };

  try {
    // ---------------------------------------------------------- seeds
    setPhase('resolve_seeds');
    let frontier: Node[] = [];
    for (const seed of project.seeds) {
      if (!seed.username) {
        emit('log', 'warn', `Seed "${seed.title}" has no public username and was skipped.`);
        continue;
      }
      try {
        const channel = await tg.describeChannel(await tg.resolveChannel(seed.username));
        frontier.push({ channel, depth: 0, discoveredVia: null });
        stats.funnel.channelsDiscovered++;
        saveChannel(frontier[frontier.length - 1] as Node, { status: 'queued' });
      } catch (err) {
        emit('log', 'warn', `Seed @${seed.username} could not be resolved: ${errorMessage(err)}`);
      }
    }
    if (frontier.length === 0) throw new Error('None of the seed channels could be resolved.');
    persist();

    // ---------------------------------------------------------- walk
    for (let depth = 0; depth <= settings.depth && frontier.length > 0; depth++) {
      if (cancelled()) break;
      setPhase('crawl');
      stats.depthReached = Math.max(stats.depthReached, depth);
      emit('log', 'info', `Depth ${depth}: ${frontier.length} channel(s) to read.`);

      const level: { node: Node; postsFetched: number; postsAfterPrefilter: number }[] = [];
      const verdictsByChannel = new Map<string, JevVerdict[]>();
      const jevInputs: JevInput[] = [];

      // Pass A — read posts, run the deterministic prefilter
      for (const node of frontier) {
        if (cancelled()) break;
        if (read.has(node.channel.tgId)) continue;
        read.add(node.channel.tgId);

        let posts: db.NewPost[] = [];
        try {
          posts = await tg.fetchPosts(node.channel, { limit: settings.postsPerChannel, sinceUnix });
        } catch (err) {
          saveChannel(node, { status: 'failed', reason: errorMessage(err) });
          emit('log', 'warn', `Could not read @${node.channel.username ?? node.channel.title}: ${errorMessage(err)}`);
          continue;
        }

        db.insertPosts(runId, posts);
        const results = prefilter.apply(posts);
        let kept = 0;
        for (const { post, verdict } of results) {
          db.setPrefilterVerdict(runId, post.channelTgId, post.msgId, verdict.keep ? 'keep' : 'drop', verdict.reason);
          if (!verdict.keep) continue;
          kept++;
          const key = postKey(post.channelTgId, post.msgId);
          jevInputs.push({ key, channel: node.channel.title, text: post.text });
        }

        const channelStats = db.emptyChannelStats();
        channelStats.postsFetched = posts.length;
        channelStats.postsAfterPrefilter = kept;
        stats.funnel.postsFetched += posts.length;
        stats.funnel.postsAfterPrefilter += kept;
        stats.funnel.channelsFetched++;

        level.push({ node, postsFetched: posts.length, postsAfterPrefilter: kept });
        saveChannel(node, { status: 'fetched', stats: channelStats });
        emit('posts', 'info', `${node.channel.title}: ${posts.length} posts, ${kept} after prefilter`, {
          tgId: node.channel.tgId,
          title: node.channel.title,
          fetched: posts.length,
          kept,
        });
        persist();
        await sleep(250);
      }

      if (cancelled()) break;

      // Pass B — Jev decides, per post, whether it belongs in this digest
      if (jevInputs.length > 0) {
        setPhase('jev');
        const outcome = await classifyWithJev(jevInputs, topic, {
          onBatch: ({ batch, total, posts }) =>
            emit('jev', 'info', `Jev batch ${batch}/${total}: ${posts} posts classified`, { batch, total, posts }),
          onBatchError: ({ batch, total, error }) =>
            emit('jev', 'warn', `Jev batch ${batch}/${total} failed: ${error}`, { batch, total }),
        });
        stats.cost.jevCalls += outcome.calls;
        stats.cost.jevInputTokens += outcome.usage.inputTokens;
        stats.cost.jevCostUsd += outcome.usage.costUsd;
        stats.cost.totalUsd = stats.cost.jevCostUsd + stats.cost.chatCostUsd;

        for (const input of jevInputs) {
          const verdict = outcome.verdicts.get(input.key);
          if (!verdict) continue;
          const [channelTgId, msgId] = input.key.split(':');
          db.setJevVerdict(runId, channelTgId as string, Number(msgId), verdict);
          const bucket = verdictsByChannel.get(channelTgId as string) ?? [];
          bucket.push(verdict);
          if (verdict.keep) stats.funnel.postsAfterJev++;
          verdictsByChannel.set(channelTgId as string, bucket);
        }

        emit('jev', 'success', `Jev kept ${stats.funnel.postsAfterJev} of ${jevInputs.length} posts so far`, {
          kept: stats.funnel.postsAfterJev,
          considered: jevInputs.length,
          costUsd: stats.cost.jevCostUsd,
        });
        persist();
      }

      if (cancelled()) break;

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
          if (cancelled()) break;
          if (!item.expand) {
            stats.funnel.channelsGatedOut++;
            saveChannel(node, { status: 'gated_out', score: item.score, stats: item.stats, reason: item.reason });
            continue;
          }
          if (!node.channel.username) {
            saveChannel(node, { status: 'gated_out', score: item.score, stats: item.stats, reason: 'no public username' });
            continue;
          }
          if (joins >= cfg.telegram.maxJoinsPerRun) {
            saveChannel(node, { status: 'gated_out', score: item.score, stats: item.stats, reason: 'join cap reached' });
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
              stats.funnel.channelsDiscovered++;
              added++;
              const child: Node = { channel: candidate, depth: depth + 1, discoveredVia: node.channel.tgId };
              nextFrontier.push(child);
              saveChannel(child, { status: 'queued' });
            }
            stats.funnel.channelsExpanded++;
            saveChannel(node, { status: 'expanded', score: item.score, stats: item.stats });
            emit('expand', 'info', `${node.channel.title} → ${added} new similar channel(s)`, {
              tgId: node.channel.tgId,
              title: node.channel.title,
              added,
              suggested: similar.length,
              score: item.score,
            });
          } catch (err) {
            saveChannel(node, { status: 'gated_out', score: item.score, stats: item.stats, reason: errorMessage(err) });
            emit('log', 'warn', `No similar channels for ${node.channel.title}: ${errorMessage(err)}`);
          }
          persist();
        }
      } else {
        for (const { node, item } of judged) {
          saveChannel(node, { status: 'fetched', score: item.score, stats: item.stats });
        }
      }

      frontier = nextFrontier;
      persist();
    }

    if (cancelled()) {
      finish('cancelled', null);
      return;
    }

    // ---------------------------------------------------------- corpus
    const survivors: PostRecord[] = db.listPosts(runId, { stage: 'jev', limit: 5000 });
    if (survivors.length === 0) {
      throw new Error(
        'No posts survived filtering. Widen the lookback window, add more seeds, or lower the Jev thresholds in config.yaml.',
      );
    }

    // ---------------------------------------------------------- digest corpus
    const selected = await selectDigestCorpus(
      { posts: survivors, channels: db.listChannels(runId), settings: { ...cfg.llm, ...cfg.digest } },
      {
        filter: (inputs, callbacks) =>
          filterWithLlm(inputs, topic, { reasoningEffort: settings.reasoningEffort, ...callbacks }),
        reporter: {
          filterStarted: () => setPhase('llm_filter'),
          event: (level, message, data) => emit('llm', level, message, data),
          onBatch: ({ batch, total, kept }) =>
            emit('llm', 'info', `Filter batch ${batch}/${total}: ${kept} kept`, { batch, total, kept }),
          onBatchError: ({ batch, total, error }) =>
            emit('llm', 'warn', `Filter batch ${batch}/${total} failed: ${error}`, { batch, total }),
        },
      },
    );
    if (selected.filterUsed) {
      stats.cost.chatCalls += selected.calls;
      stats.cost.chatInputTokens += selected.usage.inputTokens;
      stats.cost.chatOutputTokens += selected.usage.outputTokens;
      stats.cost.chatCostUsd += selected.usage.costUsd;
      stats.cost.totalUsd = stats.cost.jevCostUsd + stats.cost.chatCostUsd;
      stats.llmFilterUsed = true;
      for (const { channelTgId, msgId, verdict } of selected.verdicts) {
        db.setLlmVerdict(runId, channelTgId, msgId, verdict);
      }
    }
    stats.funnel.postsAfterLlm = selected.corpus.length;
    if (selected.filterUsed) persist();

    // ---------------------------------------------------------- writer
    setPhase('write');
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
      windowFrom: windowFrom.toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
      windowTo: windowTo.toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
      channels,
      posts: writerPosts,
    });
    stats.cost.chatCalls += 1;
    stats.cost.chatInputTokens += written.usage.inputTokens;
    stats.cost.chatOutputTokens += written.usage.outputTokens;
    stats.cost.chatCostUsd += written.usage.costUsd;
    stats.cost.totalUsd = stats.cost.jevCostUsd + stats.cost.chatCostUsd;
    stats.funnel.postsInDigest = writerPosts.length;
    emit('llm', 'success', `Digest written by ${written.model}${written.repaired ? ' (after one repair round)' : ''}`, {
      model: written.model,
      posts: writerPosts.length,
      costUsd: written.usage.costUsd,
    });
    persist();

    // ---------------------------------------------------------- render + store
    setPhase('render');
    const allPosts = db.listPosts(runId, { limit: 6000 });
    const sources = new Map<string, SourceInfo>();
    for (const post of allPosts) {
      sources.set(postKey(post.channelTgId, post.msgId), {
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
      windowFrom: windowFrom.toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
      windowTo: windowTo.toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
      channelsCount: stats.funnel.channelsFetched,
      postsConsidered: stats.funnel.postsFetched,
      postsInDigest: writerPosts.length,
      models: {
        writer: written.model,
        filter: stats.llmFilterUsed ? cfg.llm.filterModel : null,
        jev: cfg.jev.enabled ? cfg.jev.model : null,
      },
      costUsd: stats.cost.totalUsd,
      generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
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

    emit('cost', 'info', `Total cost ${formatUsd(stats.cost.totalUsd)}`, { cost: stats.cost });
    finish('done', digest.id);
  } catch (err) {
    const message = errorMessage(err);
    emit('error', 'error', message);
    finish('failed', null, message);
  } finally {
    cancelledRuns.delete(runId);
  }

  function finish(status: 'done' | 'failed' | 'cancelled', digestId: Id | null, error: string | null = null): void {
    stats.finishedAt = new Date().toISOString();
    stats.durationMs = Date.now() - startedAt;
    db.updateRun(runId, { status, phase: status === 'done' ? 'done' : status, stats, error, digestId });
    publish(runId, {
      type: status === 'done' ? 'done' : 'error',
      level: status === 'done' ? 'success' : status === 'cancelled' ? 'warn' : 'error',
      message:
        status === 'done'
          ? `Digest ready (${stats.funnel.postsInDigest} posts from ${stats.funnel.channelsFetched} channels)`
          : status === 'cancelled'
            ? 'Run cancelled'
            : error ?? 'Run failed',
      data: { digestId, stats },
    });
  }
}
