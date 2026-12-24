import { getConfig, type AppConfig } from '../config.js';
import * as db from '../db.js';
import * as tg from '../telegram.js';
import { classifyWithJev, judgeAgain } from './jev.js';
import { planRun, snapshotsOf, type RunPlan } from './runPlan.js';
import { walkBubble } from './walk.js';
import { mtprotoTelegram } from './mtprotoTelegram.js';
import { corpusSettings, noSurvivorsMessage, postKey, selectDigestCorpus } from './digestCorpus.js';
import { filterWithLlm } from './llmFilter.js';
import { buildWriterInput, resolveLanguage, writeDigest } from './writer.js';
import { proofreadDigest } from './proofread.js';
import { paidUsage } from '../usage.js';
import { cancelRun, createRun, openRunLedger } from './runLedger.js';
import { renderDigestHtml, type SourceInfo } from './renderer.js';
import { lookbackHoursSchema } from '../projects.js';
import { appVersion } from '../version.js';
import { errorMessage, formatUtc, sleep } from '../util.js';
import { isWithoutAnswer } from '../../shared/verdicts.js';
import type { Id, PostRecord, Project } from '../../shared/types.js';

export { cancelRun };

export interface StartRunResult {
  runId: Id;
}

export interface StartRunOptions {
  /** This run's window in hours, validated by startRun; the project's lookback when absent. The project is not changed. */
  lookbackHours?: unknown;
}

export async function startRun(projectId: Id, options: StartRunOptions = {}): Promise<StartRunResult> {
  const project = db.getProject(projectId);
  if (!project) throw new Error('Project not found.');
  if (project.seeds.length === 0) throw new Error('Add at least one seed channel before running.');
  const parsedWindow = lookbackHoursSchema.optional().safeParse(options.lookbackHours);
  if (!parsedWindow.success) throw new Error('The window must be a whole number of hours between 1 and 2160.');
  const lookbackHours = parsedWindow.data ?? project.settings.lookbackHours;

  const status = await tg.status();
  if (!status.authorized) throw new Error('Telegram is not connected. Finish the setup wizard first.');

  // Read once: the config and the project can change while the run is on, and its snapshots
  // must say what it really used.
  const cfg = getConfig();
  const plan = planRun(project, lookbackHours, cfg, Date.now());
  const runId = createRun(projectId, {
    planner: cfg.llm.plannerModel,
    filter: cfg.llm.filterModel,
    writer: cfg.llm.writerModel,
    jev: plan.jev.model,
  }, lookbackHours, snapshotsOf(plan));
  void execute(runId, project, cfg, plan).catch((err) => {
    console.error(`[run ${runId}] crashed:`, err);
  });
  return { runId };
}

async function execute(runId: Id, project: Project, cfg: AppConfig, plan: RunPlan): Promise<void> {
  const settings = project.settings;
  const ledger = openRunLedger(runId);
  const stats = ledger.stats;
  const collectionId = db.collectionOfRun(runId);
  const selectionId = db.selectionOfRun(runId);
  /** A failed call whose model answered was still paid for. */
  const chargeFailedCall = (err: unknown) => {
    const paid = paidUsage(err);
    if (paid) ledger.chargeChat(1, paid);
  };

  const { brief, walk: walkSettings } = plan;
  const { sinceUnix } = walkSettings;

  try {
    // ---------------------------------------------------------- walk
    const walked = await walkBubble(
      plan.seeds,
      walkSettings,
      {
        telegram: mtprotoTelegram,
        classify: (inputs, callbacks) => classifyWithJev(inputs, brief, callbacks, plan.jev),
        // With Jev off every post is kept unasked, and there is nothing to judge.
        selectionVerdict: plan.jev.enabled ? (verdict) => judgeAgain(verdict, plan.selection) : undefined,
        pause: sleep,
        ledger,
        runId,
      },
    );
    if (walked.outcome === 'cancelled') {
      ledger.cancelled();
      return;
    }
    db.finishWalk(runId);

    // ---------------------------------------------------------- corpus
    const survivors: PostRecord[] = db.listPosts(selectionId, { stage: 'jev' });
    if (survivors.length === 0) {
      throw new Error(noSurvivorsMessage(db.listPosts(selectionId).filter((p) => isWithoutAnswer(p.jev?.reason)).length));
    }

    // ---------------------------------------------------------- digest corpus
    const selected = await selectDigestCorpus(
      { posts: survivors, channels: db.listChannels(collectionId), settings: corpusSettings(cfg) },
      {
        filter: (inputs, callbacks) =>
          filterWithLlm(inputs, brief, { reasoningEffort: settings.reasoningEffort, ...callbacks }),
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
      // The verdicts belong to the analysis, so it begins here; storing the digest finishes it.
      const analysisId = db.createRunAnalysis(runId);
      for (const { channelTgId, msgId, verdict } of selected.verdicts) {
        db.setLlmVerdict(analysisId, channelTgId, msgId, verdict);
      }
    }
    ledger.digestCorpusSelected(selected.corpus.length, { filterModelRan: selected.filterUsed });
    if (selected.filterUsed) ledger.checkpoint();

    // ---------------------------------------------------------- writer
    ledger.phase('write');
    const { selection: writerPosts, channels } = selected;

    const windowTo = new Date();
    const windowFrom = new Date(sinceUnix * 1000);
    const writerInput = buildWriterInput({
      project,
      reasoningEffort: settings.reasoningEffort,
      language: settings.language || cfg.digest.language,
      windowFrom: formatUtc(windowFrom),
      windowTo: formatUtc(windowTo),
      channels,
      posts: writerPosts,
    });
    const written = await writeDigest(writerInput).catch((err: unknown) => {
      chargeFailedCall(err);
      throw err;
    });
    ledger.chargeChat(1, written.usage);
    ledger.writerSelection(writerPosts.length);
    ledger.event('llm', 'success', `Digest written by ${written.model}${written.repaired ? ' (after one repair round)' : ''}`, {
      model: written.model,
      posts: writerPosts.length,
      costUsd: written.usage.costUsd,
    });
    ledger.checkpoint();

    // ---------------------------------------------------------- proofread
    let doc = written.doc;
    if (cfg.llm.proofread) {
      ledger.phase('proofread');
      try {
        const proofread = await proofreadDigest(doc, {
          language: resolveLanguage(writerInput),
          reasoningEffort: settings.reasoningEffort,
        });
        doc = proofread.doc;
        ledger.chargeChat(1, proofread.usage);
        ledger.event('llm', 'success', `Digest proofread by ${proofread.model}`, {
          model: proofread.model,
          costUsd: proofread.usage.costUsd,
        });
      } catch (err) {
        chargeFailedCall(err);
        ledger.event('llm', 'warn', `Proofreading failed, the digest keeps the writer's wording: ${errorMessage(err)}`);
      }
      ledger.checkpoint();
    } else {
      ledger.event('phase', 'info', 'Proofreading skipped (llm.proofread is off)', { phase: 'proofread', skipped: true });
    }

    // ---------------------------------------------------------- render + store
    ledger.phase('render');
    const allPosts = db.listPosts(selectionId);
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
      topicStatement: brief.topicStatement,
      windowFrom: formatUtc(windowFrom),
      windowTo: formatUtc(windowTo),
      channelsCount: stats.funnel.channelsFetched,
      postsConsidered: stats.funnel.postsFetched,
      postsInDigest: writerPosts.length,
      models: {
        writer: written.model,
        filter: stats.llmFilterUsed ? cfg.llm.filterModel : null,
        jev: plan.jev.enabled ? plan.jev.model : null,
      },
      costUsd: stats.cost.totalUsd,
      generatedAt: formatUtc(new Date()),
      depth: stats.depthReached,
      appVersion: appVersion(),
    };

    const html = renderDigestHtml({ doc, meta, sources });
    const digest = db.createDigest({
      projectId: project.id,
      runId,
      title: doc.title,
      subtitle: doc.subtitle,
      summary: doc.summary,
      html,
      doc,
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
