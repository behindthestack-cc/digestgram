// Asking a question of a selection: a job, and so a run. It walks nowhere and needs no Telegram.

import { effectiveEffort } from '../appSettings.js';
import { getConfig } from '../config.js';
import * as db from '../db.js';
import {
  analysisSnapshotJson,
  analysisView,
  createAnswerRun,
  createQuestionRun,
  evidenceOf,
  finishQuestion,
  saveAnswer,
  savePart,
} from '../db/questions.js';
import { inTransaction } from '../db/parts.js';
import { runJob } from '../pipeline/runJob.js';
import type { RunLedger } from '../pipeline/runLedger.js';
import { readParts } from '../readers/read.js';
import { PART_POSTS } from '../readers/limits.js';
import { readerPosts, type ReaderPost } from '../readers/split.js';
import { RECONCILER_TEMPERATURE, RECONCILER_WORDING, DEFAULT_INSTRUCTIONS as RECONCILER_INSTRUCTIONS } from '../reconciler/prompt.js';
import { reconcile } from '../reconciler/reconcile.js';
import { openRouterKey } from '../secrets.js';
import { parseQuestionSnapshot, recorded, type QuestionSnapshot } from '../snapshot.js';
import { PREFILTER_CODE_RULES } from '../pipeline/prefilter.js';
import { appVersion } from '../version.js';
import { LANGUAGES, type LanguageCode } from '../../shared/languages.js';
import { countWords } from '../../shared/words.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id, Project, RunStats } from '../../shared/types.js';
import { ANSWER_FAILED, type Answer } from '../../shared/answers.js';
import { DEFAULT_INSTRUCTIONS, READER_TEMPERATURE, READER_WORDING } from './prompt.js';
import type { QuestionRequest } from './request.js';
import { asking, questionParts, questionTask, reconcilerSettings } from './task.js';

export type StartQuestionResult = { ok: true; runId: Id; analysisId: Id } | { ok: false; error: string };

const fail = (error: string): StartQuestionResult => ({ ok: false, error });

const languageName = (code: string): string => LANGUAGES[code as LanguageCode]?.label ?? 'the language of the question';

/** What shapes the reconciler's requests, as it is now. */
function reconcilerNow(project: Project) {
  const cfg = getConfig();
  return {
    model: recorded(cfg.llm.reconcilerModel || cfg.llm.writerModel),
    settings: {
      temperature: recorded(RECONCILER_TEMPERATURE),
      reasoningEffort: recorded(effectiveEffort(project.settings.reasoningEffort)),
      inputChars: recorded(cfg.llm.writerMaxInputChars),
      maxTokens: recorded(cfg.llm.writerMaxTokens),
      nearDistance: recorded(Math.max(0, Math.round((1 - cfg.prefilter.nearDuplicateThreshold) * PREFILTER_CODE_RULES.simhashBits))),
      wording: recorded(RECONCILER_WORDING),
    },
  };
}

const NO_KEY = 'No OpenRouter key is set, so no model can be asked. Add one on the Setup page.';

/** Why a selection without a surviving post can't be asked. */
function nothingToRead(selectionId: Id): string {
  const unanswered = db.listPosts(selectionId).filter((p) => p.jev?.reason === 'jev_error' || p.jev?.reason === 'jev_refusal').length;
  return `No post survived this selection, so there is nothing to read.${
    unanswered > 0 ? ` ${countWords(unanswered, 'post is', 'posts are')} without an answer from Jev.` : ''
  } Make a selection with lower thresholds or other criteria.`;
}

export function startQuestionJob(selectionId: Id, request: QuestionRequest): StartQuestionResult {
  const selection = db.selectionRecord(selectionId);
  if (!selection) return fail('Selection not found.');
  if (selection.status === 'being_made') return fail('This selection is still being made. Try again when it is done.');
  const project = db.getProject(selection.projectId);
  if (!project) return fail('Project not found.');
  if (!openRouterKey()) return fail('No OpenRouter key is set, so no reader can be asked. Add one on the Setup page.');
  const posts = readerPosts(db.listPosts(selectionId, { stage: 'jev' }));
  if (posts.length === 0) return fail(nothingToRead(selectionId));

  // Everything that shapes the requests is read here, once: project and config can change meanwhile.
  const cfg = getConfig();
  const reader = cfg.llm.readerModel || cfg.llm.filterModel;
  const language = request.language ?? (project.settings.language || cfg.digest.language);
  const reconciler = reconcilerNow(project);
  const snapshot: QuestionSnapshot = {
    version: 3,
    kind: 'question',
    question: recorded(request.question),
    instructions: recorded(DEFAULT_INSTRUCTIONS),
    columns: recorded(request.columns),
    language: recorded(languageName(language)),
    reasoningEffort: recorded(effectiveEffort(project.settings.reasoningEffort)),
    temperature: recorded(READER_TEMPERATURE),
    models: { reader: recorded(reader), reconciler: reconciler.model },
    limits: { partChars: recorded(cfg.analysis.partChars), partPosts: recorded(PART_POSTS) },
    wording: recorded(READER_WORDING),
    reconciler: { instructions: recorded(RECONCILER_INSTRUCTIONS), ...reconciler.settings },
  };
  const parts = questionParts(snapshot, posts);

  const stats = db.emptyStats();
  stats.appVersion = appVersion();
  stats.models = { planner: '', filter: '', writer: '', jev: '', reader, reconciler: valueOf(reconciler.model) };
  stats.funnel.postsAfterJev = posts.length;
  stats.reading = { posts: posts.length, postsRead: 0, parts: parts.length, partsFailed: 0, findings: 0 };
  const { runId, analysisId } = createQuestionRun({
    projectId: project.id,
    collectionId: selection.collectionId,
    selectionId,
    stats,
    snapshot,
    parts: parts.map((p) => p.length),
  });
  runJob(runId, (ledger) => read(ledger, analysisId, snapshot, parts));
  return { ok: true, runId, analysisId };
}

async function read(ledger: RunLedger, analysisId: Id, snapshot: QuestionSnapshot, parts: ReaderPost[][]): Promise<void> {
  const task = questionTask(snapshot);
  const total = parts.reduce((n, p) => n + p.length, 0);
  ledger.phase('read');
  ledger.event('llm', 'info', `Reading ${countWords(total, 'post', 'posts')} in ${countWords(parts.length, 'part', 'parts')} with ${task.model}`);

  const { stopped } = await readParts(parts, task, Math.max(1, getConfig().llm.maxConcurrency), {
    cancelled: () => ledger.cancelRequested(),
    charge: (usage) => ledger.chargeChat(1, usage),
    sentAgain: (number, why) => ledger.event('llm', 'warn', `Part ${number} of ${parts.length} is asked once more: ${why}`),
    done(result, part) {
      // The part, its findings and its cost are stored together, so a stopped server loses at most what was on its way.
      inTransaction(() => {
        savePart(analysisId, result);
        ledger.partRead(result.state === 'read' ? part.length : 0, result.state === 'failed' ? 1 : 0, result.rows.length);
        ledger.checkpoint();
      });
      if (result.state === 'read') {
        ledger.event('llm', 'info', `Part ${result.number} of ${parts.length}: ${countWords(result.rows.length, 'finding', 'findings')}`);
      } else if (result.state === 'failed') {
        ledger.event('llm', 'warn', `Part ${result.number} of ${parts.length} failed: ${result.error}`);
      }
    },
  });

  const view = analysisView(analysisId);
  if (!view) throw new Error('The selection was deleted while it was read.');
  // After a cancel, a refused key or when nothing was read, the reconciler isn't asked.
  if (ledger.cancelRequested()) return ledger.cancelled();
  if (stopped !== null) return ledger.fail(`Reading stopped: ${stopped}`);
  if (view.postsRead === 0) {
    const why = view.parts.find((p) => p.error)?.error ?? 'No answer came.';
    return ledger.fail(`No part could be read, so there are no findings. ${why}`);
  }
  await write(ledger, analysisId);
}

/**
 * Writes the answer from what was read and ends the run. With every post read, that finishes the
 * analysis. With no finding to write from, no model is asked.
 */
export async function write(ledger: RunLedger, analysisId: Id): Promise<void> {
  const snapshot = parseQuestionSnapshot(analysisSnapshotJson(analysisId));
  const view = analysisView(analysisId);
  if (!view) throw new Error('The selection was deleted while its answer was written.');
  const findings = evidenceOf(analysisId);
  let answer: Answer = { sections: [], groups: [], names: [] };
  let costUsd = 0;
  if (findings.length > 0) {
    const settings = reconcilerSettings(snapshot);
    ledger.phase('reconcile');
    ledger.event('llm', 'info', `Writing the answer from ${countWords(findings.length, 'finding', 'findings')} with ${settings.model}`);
    const written = await reconcile(
      asking(snapshot),
      findings,
      { read: view.postsRead },
      { ...settings, concurrency: Math.max(1, getConfig().llm.maxConcurrency) },
      {
        cancelled: () => ledger.cancelRequested(),
        charge(usage) {
          costUsd += usage.costUsd;
          ledger.chargeChat(1, usage);
          ledger.checkpoint();
        },
      },
    );
    if (!written.ok) return written.cancelled ? ledger.cancelled() : ledger.fail(`${ANSWER_FAILED} ${written.error}`);
    answer = written.answer;
  }
  inTransaction(() => {
    saveAnswer(analysisId, {
      ...answer,
      model: findings.length > 0 ? view.reconciler : null,
      writtenAt: new Date().toISOString(),
      costUsd,
    });
    if (view.postsRead === view.posts) finishQuestion(analysisId);
  });
  ledger.done(null);
}

/** The snapshot and the run's numbers for asking the reconciler about an analysis, with its settings of now. */
export function toWriteWith(analysisId: Id, project: Project): { snapshot: QuestionSnapshot; stats: RunStats } {
  const snapshot = parseQuestionSnapshot(analysisSnapshotJson(analysisId));
  const now = reconcilerNow(project);
  const stats = db.emptyStats();
  stats.appVersion = appVersion();
  stats.models = { planner: '', filter: '', writer: '', jev: '', reconciler: valueOf(now.model) };
  stats.writingOnly = true;
  return {
    snapshot: { ...snapshot, models: { ...snapshot.models, reconciler: now.model }, reconciler: { instructions: snapshot.reconciler.instructions, ...now.settings } },
    stats,
  };
}

export type StartAnswerResult = { ok: true; runId: Id } | { ok: false; error: string; status: number };

/** Asks the reconciler alone for an analysis whose answer is missing. The readers aren't asked again. */
export function startAnswerJob(analysisId: Id): StartAnswerResult {
  const refuse = (error: string, status = 400): StartAnswerResult => ({ ok: false, error, status });
  const view = analysisView(analysisId);
  if (!view) return refuse('Analysis not found.', 404);
  if (view.status === 'running') return refuse('This question is being worked on right now.', 409);
  if (view.status === 'finished' || view.answer) return refuse('Its answer is written already. For a new one, ask the question again.', 409);
  if (view.postsRead === 0) return refuse('No post was read, so there is nothing to write an answer from.');
  const project = db.getProject(view.projectId);
  if (!project) return refuse('Project not found.', 404);
  if (evidenceOf(analysisId).length > 0 && !openRouterKey()) return refuse(NO_KEY);

  const { snapshot: changed, stats } = toWriteWith(analysisId, project);
  const runId = createAnswerRun(analysisId, stats, changed);
  if (!runId) return refuse('This question is being worked on right now.', 409);
  runJob(runId, (ledger) => write(ledger, analysisId));
  return { ok: true, runId };
}
