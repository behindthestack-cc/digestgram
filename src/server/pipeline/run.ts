import { getConfig, type AppConfig } from '../config.js';
import * as db from '../db.js';
import * as tg from '../telegram.js';
import { classifyWithJev, judgeAgain } from './jev.js';
import { planRun, snapshotsOf, type RunPlan } from './runPlan.js';
import { walkBubble } from './walk.js';
import { makeCriteriaSelection } from './criteriaSelection.js';
import { mtprotoTelegram } from './mtprotoTelegram.js';
import { cancelRun, createRun, openRunLedger } from './runLedger.js';
import { lookbackHoursSchema, rememberDigestLength, rememberThenRun } from '../projects.js';
import { UNKNOWN_LENGTH, isRequestedLength, mostOutputOf } from './digestLimits.js';
import { DEFAULT_LENGTH, type DigestLength } from '../../shared/digestLength.js';
import { errorMessage, sleep } from '../util.js';
import { recorded } from '../snapshot.js';
import { shapeDigest, windowEndOf, writeDigestFrom } from './digest.js';
import { askThen, chosenThen } from './thenRun.js';
import { NOTHING, type RunThen } from '../../shared/thenRun.js';
import type { Id, Project } from '../../shared/types.js';

export { cancelRun };

export interface StartRunResult {
  runId: Id;
}

export interface StartRunOptions {
  /** This run's window in hours, validated by startRun; the project's lookback when absent. The project is not changed. */
  lookbackHours?: unknown;
  /** What to run on the selection; the project's last choice when absent. It is remembered. */
  thenRun?: unknown;
  /** The digest's length; the project's last one when absent. It is remembered where the digest follows. */
  digestLength?: unknown;
}

export async function startRun(projectId: Id, options: StartRunOptions = {}): Promise<StartRunResult> {
  const project = db.getProject(projectId);
  if (!project) throw new Error('Project not found.');
  if (project.seeds.length === 0) throw new Error('Add at least one seed channel before running.');
  const parsedWindow = lookbackHoursSchema.optional().safeParse(options.lookbackHours);
  if (!parsedWindow.success) throw new Error('The window must be a whole number of hours between 1 and 2160.');
  const lookbackHours = parsedWindow.data ?? project.settings.lookbackHours;

  const chosen = chosenThen(project, options.thenRun);
  const requested = options.digestLength;
  if (!isRequestedLength(requested)) throw new Error(UNKNOWN_LENGTH);
  const length = requested ?? project.settings.digestLength ?? DEFAULT_LENGTH;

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
  }, lookbackHours, snapshotsOf(plan), plan.walkQuestion.own, chosen.then);
  if (options.thenRun !== undefined) rememberThenRun(projectId, chosen.choice);
  if (requested !== undefined && !chosen.then) rememberDigestLength(projectId, requested);
  void execute(runId, project, cfg, plan, chosen.then, length).catch((err) => {
    console.error(`[run ${runId}] crashed:`, err);
  });
  return { runId };
}

async function execute(
  runId: Id,
  project: Project,
  cfg: AppConfig,
  plan: RunPlan,
  then: RunThen | undefined,
  length: DigestLength,
): Promise<void> {
  const ledger = openRunLedger(runId);
  const collectionId = db.collectionOfRun(runId);
  let selectionId = db.selectionOfRun(runId);
  const { brief, walk: walkSettings, walkQuestion } = plan;

  try {
    // ---------------------------------------------------------- walk
    const walked = await walkBubble(
      plan.seeds,
      walkSettings,
      {
        telegram: mtprotoTelegram,
        classify: (inputs, callbacks) => classifyWithJev(inputs, walkQuestion.brief, callbacks, plan.jev),
        // With Jev off every post is kept unasked, and there is nothing to judge.
        // With a walk topic of its own the walk's selection holds the walk's verdicts.
        selectionVerdict: plan.jev.enabled && !walkQuestion.own ? (verdict) => judgeAgain(verdict, plan.selection) : undefined,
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
    if (walkQuestion.own) {
      const made = await makeCriteriaSelection(runId, selectionId, plan, ledger);
      if (made === null) return;
      selectionId = made;
    }

    if (then) {
      if (then.choice === NOTHING) return ledger.done(null);
      if (ledger.cancelRequested()) return ledger.cancelled();
      return await askThen(selectionId, then, ledger);
    }

    // ---------------------------------------------------------- digest
    const shape = shapeDigest({
      project,
      cfg,
      criteria: brief,
      since: recorded(walkSettings.sinceUnix),
      windowEnd: windowEndOf(collectionId),
      jev: recorded(plan.jev.enabled ? plan.jev.model : null),
      length,
      modelMaxOutput: await mostOutputOf(cfg.llm.writerModel),
    });
    const digestId = await writeDigestFrom({ runId, collectionId, selectionId, shape, ledger, cancelled: () => ledger.cancelRequested() });
    if (digestId === null) ledger.cancelled();
    else ledger.done(digestId);
  } catch (err) {
    const message = errorMessage(err);
    ledger.fail(message);
  } finally {
    ledger.release();
  }
}
