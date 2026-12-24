// Asking a question of a selection: a job, and so a run. It walks nowhere and needs no Telegram.

import { effectiveEffort } from '../appSettings.js';
import { getConfig } from '../config.js';
import * as db from '../db.js';
import { createQuestionRun, finishQuestion, savePart, analysisView } from '../db/questions.js';
import { inTransaction } from '../db/parts.js';
import { runJob } from '../pipeline/runJob.js';
import type { RunLedger } from '../pipeline/runLedger.js';
import { readParts } from '../readers/read.js';
import { PART_POSTS } from '../readers/limits.js';
import { readerPosts, type ReaderPost } from '../readers/split.js';
import { openRouterKey } from '../secrets.js';
import { recorded, type QuestionSnapshot } from '../snapshot.js';
import { appVersion } from '../version.js';
import { LANGUAGES, type LanguageCode } from '../../shared/languages.js';
import { countWords } from '../../shared/words.js';
import type { Id, RunStats } from '../../shared/types.js';
import { DEFAULT_INSTRUCTIONS, READER_TEMPERATURE, READER_WORDING } from './prompt.js';
import type { QuestionRequest } from './request.js';
import { questionParts, questionTask } from './task.js';

export type StartQuestionResult = { ok: true; runId: Id; analysisId: Id } | { ok: false; error: string };

const fail = (error: string): StartQuestionResult => ({ ok: false, error });

const languageName = (code: string): string => LANGUAGES[code as LanguageCode]?.label ?? 'the language of the question';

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
  const snapshot: QuestionSnapshot = {
    version: 3,
    kind: 'question',
    question: recorded(request.question),
    instructions: recorded(DEFAULT_INSTRUCTIONS),
    columns: recorded(request.columns),
    language: recorded(languageName(language)),
    reasoningEffort: recorded(effectiveEffort(project.settings.reasoningEffort)),
    temperature: recorded(READER_TEMPERATURE),
    models: { reader: recorded(reader) },
    limits: { partChars: recorded(cfg.analysis.partChars), partPosts: recorded(PART_POSTS) },
    wording: recorded(READER_WORDING),
  };
  const parts = questionParts(snapshot, posts);

  const stats = db.emptyStats();
  stats.appVersion = appVersion();
  stats.models = { planner: '', filter: '', writer: '', jev: '', reader };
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
  if (view.postsRead === view.posts) {
    finishQuestion(analysisId);
    return ledger.done(null);
  }
  if (view.parts.some((p) => p.state === 'not_reached') && ledger.cancelRequested()) return ledger.cancelled();
  if (stopped !== null) return ledger.fail(`Reading stopped: ${stopped}`);
  if (view.postsRead === 0) {
    const why = view.parts.find((p) => p.error)?.error ?? 'No answer came.';
    return ledger.fail(`No part could be read, so there are no findings. ${why}`);
  }
  ledger.done(null);
}
