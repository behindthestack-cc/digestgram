import { getConfig } from '../config.js';
import * as db from '../db.js';
import { publish } from '../events.js';
import * as tg from '../telegram.js';
import { Prefilter } from './prefilter.js';
import { classifyWithJev, type JevInput, type JevTopic } from './jev.js';
import { filterWithLlm, type FilterInput } from './llmFilter.js';
import { writeDigest, type WriterPost } from './writer.js';
import { renderDigestHtml, type SourceInfo } from './renderer.js';
import { errorMessage, formatUsd, sleep, truncate } from '../util.js';
import type { Project } from '../db.js';
import type { ChannelRecord, ChannelStats, Id, PostRecord, RunPhase, RunStats } from '../../shared/types.js';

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

function emptyChannelStats(): ChannelStats {
  return {
    postsFetched: 0,
    postsAfterPrefilter: 0,
    postsAfterJev: 0,
    meanRelevance: 0,
    meanSignal: 0,
    keptRatio: 0,
  };
}

function postKey(channelTgId: string, msgId: number): string {
  return `${channelTgId}:${msgId}`;
}

/**
 * Channel score in 0..1: how relevant and how signal-rich its posts are, with a
 * saturation term so a channel that only posted twice cannot score like a busy one.
 */
function scoreChannel(stats: ChannelStats, minKept: number): number {
  const saturation = Math.min(1, stats.postsAfterJev / Math.max(1, minKept * 2));
  return Math.round((0.5 * stats.meanRelevance + 0.3 * stats.meanSignal + 0.2 * saturation) * 1000) / 1000;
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

  const topic: JevTopic = {
    topic:
      project.brief.topicStatement?.trim() ||
      project.brief.description?.trim() ||
      `Posts from the Telegram bubble "${project.name}"`,
    exclusions: (project.brief.exclusions ?? []).filter(Boolean).join('; '),
  };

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
      stats: patch.stats ?? emptyChannelStats(),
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

      interface LevelChannel {
        node: Node;
        stats: ChannelStats;
        score: number;
        gatePassed: boolean;
      }
      const level: LevelChannel[] = [];
      const jevInputs: JevInput[] = [];
      const keyToChannel = new Map<string, string>();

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
          keyToChannel.set(key, node.channel.tgId);
          jevInputs.push({ key, channel: node.channel.title, text: post.text });
        }

        const channelStats = emptyChannelStats();
        channelStats.postsFetched = posts.length;
        channelStats.postsAfterPrefilter = kept;
        stats.funnel.postsFetched += posts.length;
        stats.funnel.postsAfterPrefilter += kept;
        stats.funnel.channelsFetched++;

        const described = posts.length > 0 ? node.channel : node.channel;
        level.push({ node: { ...node, channel: described }, stats: channelStats, score: 0, gatePassed: false });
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

        const perChannel = new Map<string, { rel: number[]; sig: number[]; kept: number }>();
        for (const input of jevInputs) {
          const verdict = outcome.verdicts.get(input.key);
          if (!verdict) continue;
          const [channelTgId, msgId] = input.key.split(':');
          db.setJevVerdict(runId, channelTgId as string, Number(msgId), verdict);
          const bucket = perChannel.get(channelTgId as string) ?? { rel: [], sig: [], kept: 0 };
          bucket.rel.push(verdict.relevance);
          bucket.sig.push(verdict.signal);
          if (verdict.keep) {
            bucket.kept++;
            stats.funnel.postsAfterJev++;
          }
          perChannel.set(channelTgId as string, bucket);
        }

        for (const item of level) {
          const bucket = perChannel.get(item.node.channel.tgId);
          if (bucket) {
            const sample = Math.min(bucket.rel.length, Math.max(1, cfg.crawl.gateSamplePosts));
            const rel = bucket.rel.slice(0, sample);
            const sig = bucket.sig.slice(0, sample);
            item.stats.meanRelevance = rel.reduce((a, b) => a + b, 0) / rel.length;
            item.stats.meanSignal = sig.reduce((a, b) => a + b, 0) / sig.length;
            item.stats.postsAfterJev = bucket.kept;
          }
          item.stats.keptRatio =
            item.stats.postsFetched > 0 ? item.stats.postsAfterJev / item.stats.postsFetched : 0;
          item.score = scoreChannel(item.stats, cfg.crawl.expandMinKeptPosts);
          item.gatePassed =
            item.stats.postsAfterJev >= cfg.crawl.expandMinKeptPosts && item.score >= cfg.crawl.expandMinChannelScore;
        }

        emit('jev', 'success', `Jev kept ${stats.funnel.postsAfterJev} of ${jevInputs.length} posts so far`, {
          kept: stats.funnel.postsAfterJev,
          considered: jevInputs.length,
          costUsd: stats.cost.jevCostUsd,
        });
        persist();
      }

      if (cancelled()) break;

      // Pass C — only channels that survived the gate get their similar channels pulled
      const nextFrontier: Node[] = [];
      if (depth < settings.depth) {
        for (const item of level) {
          if (cancelled()) break;
          const node = item.node;
          if (!item.gatePassed) {
            stats.funnel.channelsGatedOut++;
            saveChannel(node, {
              status: 'gated_out',
              score: item.score,
              stats: item.stats,
              reason:
                item.stats.postsAfterJev < cfg.crawl.expandMinKeptPosts
                  ? `only ${item.stats.postsAfterJev} surviving post(s), needs ${cfg.crawl.expandMinKeptPosts}`
                  : `score ${item.score} below ${cfg.crawl.expandMinChannelScore}`,
            });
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
        for (const item of level) {
          saveChannel(item.node, { status: 'fetched', score: item.score, stats: item.stats });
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
    const rank = (p: PostRecord) => 0.55 * (p.jev?.signal ?? 0) + 0.45 * (p.jev?.relevance ?? 0);
    survivors.sort((a, b) => rank(b) - rank(a) || b.views - a.views);

    // ---------------------------------------------------------- cheap LLM filter
    let corpus = survivors;
    const corpusChars = survivors.reduce((sum, p) => sum + p.text.length, 0);
    const skipFilter =
      cfg.llm.filterStage === 'never' ||
      (cfg.llm.filterStage === 'auto' && corpusChars <= cfg.llm.autoSkipFilterMaxChars);

    if (skipFilter) {
      emit(
        'llm',
        'info',
        cfg.llm.filterStage === 'never'
          ? 'LLM filter disabled by configuration — the writer model reads the posts directly.'
          : `Corpus is small (${corpusChars.toLocaleString('en-US')} chars) — skipping the filter model, the writer reads the posts directly.`,
        { chars: corpusChars, skipped: true },
      );
    } else {
      setPhase('llm_filter');
      const inputs: FilterInput[] = survivors.slice(0, 400).map((p) => ({
        key: postKey(p.channelTgId, p.msgId),
        channel: p.channelTitle ?? p.channelTgId,
        text: p.text,
        views: p.views,
        signal: p.jev?.signal ?? 0,
        relevance: p.jev?.relevance ?? 0,
      }));
      const outcome = await filterWithLlm(inputs, topic, {
        reasoningEffort: settings.reasoningEffort,
        onBatch: ({ batch, total, kept }) =>
          emit('llm', 'info', `Filter batch ${batch}/${total}: ${kept} kept`, { batch, total, kept }),
        onBatchError: ({ batch, total, error }) =>
          emit('llm', 'warn', `Filter batch ${batch}/${total} failed: ${error}`, { batch, total }),
      });
      stats.cost.chatCalls += outcome.calls;
      stats.cost.chatInputTokens += outcome.usage.inputTokens;
      stats.cost.chatOutputTokens += outcome.usage.outputTokens;
      stats.cost.chatCostUsd += outcome.usage.costUsd;
      stats.cost.totalUsd = stats.cost.jevCostUsd + stats.cost.chatCostUsd;
      stats.llmFilterUsed = true;

      const kept: PostRecord[] = [];
      for (const post of survivors) {
        const verdict = outcome.verdicts.get(postKey(post.channelTgId, post.msgId));
        if (!verdict) continue;
        db.setLlmVerdict(runId, post.channelTgId, post.msgId, verdict);
        if (verdict.keep) kept.push({ ...post, llm: verdict });
      }
      if (kept.length === 0) {
        emit('llm', 'warn', 'The filter model kept nothing — falling back to the Jev-approved posts.');
      } else {
        corpus = kept;
        kept.sort((a, b) => (b.llm?.importance ?? 0) - (a.llm?.importance ?? 0) || rank(b) - rank(a));
      }
      stats.funnel.postsAfterLlm = corpus.length;
      persist();
    }
    if (!stats.llmFilterUsed) stats.funnel.postsAfterLlm = corpus.length;

    // ---------------------------------------------------------- writer
    setPhase('write');
    const channels = db.listChannels(runId).filter((c) => c.status !== 'queued' && c.status !== 'failed');
    const writerPosts: WriterPost[] = [];
    let budget = cfg.llm.writerMaxInputChars;
    for (const post of corpus) {
      if (writerPosts.length >= cfg.digest.maxItemsForWriter) break;
      const text = truncate(post.text, cfg.digest.writerPostChars);
      const cost = text.length + (post.llm?.gist?.length ?? 0) + 160;
      if (budget - cost < 0 && writerPosts.length > 0) break;
      budget -= cost;
      const derived = 1 + Math.round(4 * rank(post));
      writerPosts.push({
        key: postKey(post.channelTgId, post.msgId),
        channel: post.channelTitle ?? post.channelTgId,
        username: post.channelUsername ?? null,
        date: post.date,
        views: post.views,
        importance: post.llm?.importance ?? derived,
        gist: post.llm?.gist ?? truncate(post.text.replace(/\s+/g, ' '), 160),
        text,
      });
    }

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
      channels: channels.map((c) => ({ title: c.title, username: c.username, participants: c.participants })),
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
