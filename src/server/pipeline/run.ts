import { getConfig, type AppConfig } from '../config.js';
import * as db from '../db.js';
import * as tg from '../telegram.js';
import { classifyWithJev, judgeAgain } from '../filter/jev.js';
import { planRun, snapshotsOf, type RunPlan } from './runPlan.js';
import { walkBubble } from './walk.js';
import { makeCriteriaSelection } from './criteriaSelection.js';
import { mtprotoTelegram } from './mtprotoTelegram.js';
import { selectionReady } from '../selections/ready.js';
import type { RunLedger } from '../runs.js';
import { createRun, type WalkLedger } from './walkLedger.js';
import { runWalk } from './runWalk.js';
import { lookbackHoursSchema } from './lookback.js';
import { rememberDigestLength, rememberThenRun } from '../db/projects.js';
import { UNKNOWN_LENGTH, isRequestedLength } from './digestLimits.js';
import { mostOutputOf } from '../models/mostOutput.js';
import { modelOf } from '../models/roles.js';
import { DEFAULT_LENGTH, type DigestLength } from '../../shared/digestLength.js';
import { sleep } from '../util.js';
import { recorded } from '../snapshot.js';
import { digestReady, shapeDigest, windowEndOf, writeDigestFrom, type DigestJob } from './digest.js';
import { NOTHING, type RunThen } from '../../shared/thenRun.js';
import type { Id, Project } from '../../shared/types.js';
import { heldAtStop } from '../stop.js';

export interface StartRunResult {
  runId: Id;
}

export interface StartRunOptions {
  /** This run's window in hours, validated by startWalk; the project's lookback when absent. The project is not changed. */
  lookbackHours?: unknown;
  /** What to run on the selection; the project's last choice when absent. It is remembered. */
  thenRun?: unknown;
  /** The digest's length; the project's last one when absent. It is remembered where the digest follows. */
  digestLength?: unknown;
}

/** What a run does with its selection, which the walk itself doesn't know. */
export interface Follows {
  /** What the run is to be followed by. Throws when the request names a prompt that doesn't exist. */
  chosenThen(project: Project, requested: unknown): { choice: string; then: RunThen | undefined };
  /** Asks the chosen prompt of the selection and ends the run. */
  askThen(selectionId: Id, then: RunThen, ledger: RunLedger): Promise<void>;
  startCheck: DigestJob['startCheck'];
}

export async function startWalk(projectId: Id, options: StartRunOptions, follows: Follows): Promise<StartRunResult> {
  const project = db.getProject(projectId);
  if (!project) throw new Error('Project not found.');
  if (project.seeds.length === 0) throw new Error('Add at least one seed channel before running.');
  const parsedWindow = lookbackHoursSchema.optional().safeParse(options.lookbackHours);
  if (!parsedWindow.success) throw new Error('The window must be a whole number of hours between 1 and 2160.');
  const lookbackHours = parsedWindow.data ?? project.settings.lookbackHours;

  const chosen = follows.chosenThen(project, options.thenRun);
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
    planner: modelOf('planner', cfg),
    filter: modelOf('filter', cfg),
    writer: modelOf('writer', cfg),
    jev: plan.jev.model,
  }, lookbackHours, snapshotsOf(plan), plan.walkQuestion.own, chosen.then);
  if (options.thenRun !== undefined) rememberThenRun(projectId, chosen.choice);
  if (requested !== undefined && !chosen.then) rememberDigestLength(projectId, requested);
  runWalk(runId, (ledger) => execute(ledger, runId, project, cfg, plan, chosen.then, length, follows), { printWholeCrash: true });
  return { runId };
}

async function execute(
  ledger: WalkLedger,
  runId: Id,
  project: Project,
  cfg: AppConfig,
  plan: RunPlan,
  then: RunThen | undefined,
  length: DigestLength,
  follows: Follows,
): Promise<void> {
  const collectionId = db.collectionOfRun(runId);
  let selectionId = db.selectionOfRun(runId);
  const { brief, walk: walkSettings, walkQuestion } = plan;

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
  await heldAtStop();
  db.finishWalk(runId);
  if (walkQuestion.own) {
    const made = await makeCriteriaSelection(runId, selectionId, plan, ledger);
    if (made === null) return;
    selectionId = made;
  }

  if (then) {
    if (then.choice === NOTHING) return ledger.done(selectionReady(ledger.stats));
    if (ledger.cancelRequested()) return ledger.cancelled();
    return await follows.askThen(selectionId, then, ledger);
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
    modelMaxOutput: await mostOutputOf(modelOf('writer', cfg)),
  });
  const digestId = await writeDigestFrom({ startCheck: follows.startCheck, runId, collectionId, selectionId, shape, ledger, cancelled: () => ledger.cancelRequested() });
  if (digestId === null) ledger.cancelled();
  else ledger.done(digestReady(ledger.stats), { digestId });
}
