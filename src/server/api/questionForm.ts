// The routes of the form of a question: what it starts from, what asking would cost and the
// planner's suggestion of columns.

import type { FastifyInstance } from 'fastify';
import { getConfig } from '../config.js';
import * as db from '../db.js';
import { analysisSnapshotJson, analysisView } from '../db/questions.js';
import { selectionExists } from '../db/overview.js';
import { estimateQuestion, pricesOf } from '../questions/estimate.js';
import { DEFAULT_INSTRUCTIONS, FIXED } from '../questions/prompt.js';
import { DEFAULT_INSTRUCTIONS as RECONCILER_INSTRUCTIONS, systemPrompt as reconcilerPrompt, type Stage } from '../reconciler/prompt.js';
import { parseEstimated } from '../questions/request.js';
import { defaultReader, defaultReconciler, QUESTIONS_OWN, snapshotFor } from '../questions/snapshotFor.js';
import { suggestColumns } from '../questions/suggest.js';
import { parseQuestionSnapshot } from '../snapshot.js';
import { LANGUAGES, LANGUAGE_CODES } from '../../shared/languages.js';
import { MAX_QUESTION_LENGTH } from '../../shared/questions.js';
import type { QuestionFrom } from '../../shared/questionForm.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id, Project } from '../../shared/types.js';
import { SOMETHING_TO_SEE } from '../../shared/columnCheck.js';
import { fail } from './shared.js';

/** A selection and its project, or null. */
function selectionProject(id: Id): Project | null {
  const record = db.selectionRecord(id);
  return record ? db.getProject(record.projectId) : null;
}

/** What an analysis was asked with, as the form takes it; null when the analysis doesn't exist. */
function fromAnalysis(id: Id): QuestionFrom | null {
  if (!analysisView(id)) return null;
  const snapshot = parseQuestionSnapshot(analysisSnapshotJson(id));
  const languageName = valueOf(snapshot.language) ?? '';
  const code = languageName === QUESTIONS_OWN ? 'auto' : LANGUAGE_CODES.find((c) => LANGUAGES[c].label === languageName);
  return {
    question: valueOf(snapshot.question) ?? '',
    columns: valueOf(snapshot.columns) ?? [],
    language: code ?? null,
    languageName,
    instructions: {
      reader: valueOf(snapshot.instructions) ?? DEFAULT_INSTRUCTIONS,
      reconciler: valueOf(snapshot.reconciler.instructions) ?? RECONCILER_INSTRUCTIONS,
    },
    models: {
      reader: valueOf(snapshot.models.reader) ?? defaultReader(),
      reconciler: valueOf(snapshot.models.reconciler) ?? defaultReconciler(),
    },
    partChars: valueOf(snapshot.limits.partChars) ?? getConfig().analysis.partChars,
  };
}

/** Without instructions a prompt is the two line breaks before the fixed part, and that part. */
const fixedOf = (stage: Stage): string => reconcilerPrompt(stage, '').trimStart();

export function registerQuestionForm(app: FastifyInstance): void {
  app.get('/api/selections/:id/question-form', async (req, reply) => {
    const project = selectionProject((req.params as { id: Id }).id);
    if (!project) return fail(reply, 'Selection not found.', 404);
    const { from: fromId } = req.query as { from?: string };
    const from = fromId ? fromAnalysis(fromId) : null;
    if (fromId && !from) return fail(reply, 'The analysis this form was to start from doesn’t exist any more.', 404);
    const cfg = getConfig();
    return reply.send({
      form: {
        defaults: {
          instructions: { reader: DEFAULT_INSTRUCTIONS, reconciler: RECONCILER_INSTRUCTIONS },
          fixed: {
            reader: FIXED,
            reconciler: { answer: fixedOf('answer'), group: fixedOf('group'), names: fixedOf('names'), merge: fixedOf('merge'), write: fixedOf('write') } satisfies Record<Stage, string>,
          },
          models: { reader: defaultReader(), reconciler: defaultReconciler() },
          partChars: cfg.analysis.partChars,
          projectLanguage: project.settings.language || cfg.digest.language,
        },
        from,
      },
    });
  });

  app.post('/api/selections/:id/question-estimate', async (req, reply) => {
    const { id } = req.params as { id: Id };
    const project = selectionProject(id);
    if (!project) return fail(reply, 'Selection not found.', 404);
    const parsed = parseEstimated(req.body);
    if (!parsed.ok) return fail(reply, parsed.error);
    const snapshot = snapshotFor(parsed.question, project);
    return reply.send({ estimate: estimateQuestion(id, snapshot, await pricesOf(parsed.question.models), parsed.question.draw) });
  });

  app.post('/api/selections/:id/column-suggestion', async (req, reply) => {
    const { id } = req.params as { id: Id };
    if (!selectionExists(id)) return fail(reply, 'Selection not found.', 404);
    const question = String((req.body as { question?: unknown } | null)?.question ?? '').trim();
    if (!SOMETHING_TO_SEE.test(question) || question.length > MAX_QUESTION_LENGTH) {
      return fail(reply, 'Write your question first: the columns are suggested for it.');
    }
    try {
      return reply.send({ suggestion: await suggestColumns(id, question) });
    } catch (err) {
      return fail(reply, err, 502);
    }
  });
}
