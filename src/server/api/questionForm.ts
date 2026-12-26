// The routes of the form of a question: what it starts from, what asking would cost and the
// planner's suggestion of columns.

import type { FastifyInstance } from 'fastify';
import * as db from '../db.js';
import { selectionExists } from '../db/overview.js';
import { estimateQuestion, pricesOf } from '../questions/estimate.js';
import { parseEstimated } from '../questions/request.js';
import { formDefaults } from '../questions/formDefaults.js';
import { fromAnalysis } from '../questions/from.js';
import { allPrompts } from '../questions/prompts.js';
import { askedPostsLanguage, modelsAsked, snapshotFor } from '../questions/snapshotFor.js';
import { keptPosts } from '../questions/estimateKept.js';
import { suggestColumns } from '../questions/suggest.js';
import { resolveOnly } from '../questions/only.js';
import { NO_SUCH_SET } from '../questions/commentsAsked.js';
import { readableSet, readableSets } from '../db/commentEntries.js';
import { afterOf } from '../questions/after.js';
import { originsOfASelection } from '../db/origins.js';
import { MAX_QUESTION_LENGTH } from '../../shared/questions.js';
import type { Id, Project } from '../../shared/types.js';
import { SOMETHING_TO_SEE } from '../../shared/columnCheck.js';
import { fail } from './shared.js';
import { formFromMadeFor } from '../scopeCheck/madeFor.js';

/** A selection and its project, or null. */
function selectionProject(id: Id): Project | null {
  const record = db.selectionRecord(id);
  return record ? db.getProject(record.projectId) : null;
}

export function registerQuestionForm(app: FastifyInstance): void {
  app.get('/api/selections/:id/question-form', async (req, reply) => {
    const project = selectionProject((req.params as { id: Id }).id);
    if (!project) return fail(reply, 'Selection not found.', 404);
    const { from: fromId } = req.query as { from?: string };
    const from = fromId ? fromAnalysis(fromId) : null;
    if (fromId && !from) return fail(reply, 'The analysis this form was to start from doesn’t exist any more.', 404);
    const { id } = req.params as { id: Id };
    const made = (req.query as { made?: string }).made ? formFromMadeFor(id) : null;
    const after = afterOf(id, (req.query as { after?: string }).after, fromId);
    if (after && !after.ok) return fail(reply, after.error);
    const commentSets = readableSets(id);
    const origins = originsOfASelection(id)?.names;
    return reply.send({
      form: {
        ...(after ? { after: after.after } : {}),
        defaults: formDefaults(project.settings.language),
        from: made ?? from,
        prompts: allPrompts(),
        ...(commentSets.length > 0 ? { commentSets } : {}),
        ...(origins ? { origins } : {}),
      },
    });
  });

  app.post('/api/selections/:id/question-estimate', async (req, reply) => {
    const { id } = req.params as { id: Id };
    const project = selectionProject(id);
    if (!project) return fail(reply, 'Selection not found.', 404);
    const parsed = parseEstimated(req.body);
    if (!parsed.ok) return fail(reply, parsed.error);
    const only = parsed.question.only ? resolveOnly(parsed.question.only, id) : null;
    if (only && !only.ok) return fail(reply, only.error);
    const set = parsed.question.comments?.set;
    const setGone = () => set !== undefined && !readableSet(set, id);
    if (setGone()) return fail(reply, NO_SUCH_SET);
    // What may have been deleted while this request waited. The comments are read while the price is
    // worked out, so without their set it would be a price that leaves them out.
    const gone = () => (!selectionExists(id) ? fail(reply, 'Selection not found.', 404) : setGone() ? fail(reply, NO_SUCH_SET) : null);
    try {
      const models = modelsAsked(parsed.question.models);
      const prices = await pricesOf(models);
      const kept = await keptPosts(id);
      const language = await askedPostsLanguage(parsed.question, project, kept, only?.only);
      // From here to the first wait of the estimate, everything is read at one moment.
      const now = selectionProject(id);
      if (!now) return gone();
      const snapshot = snapshotFor(parsed.question, now, id, null, only?.only, kept.posts, language, models);
      const estimate = await estimateQuestion(id, kept, snapshot, prices, parsed.question.draw);
      return gone() ?? reply.send({ estimate });
    } catch (err) {
      const said = gone();
      if (said) return said;
      throw err;
    }
  });

  app.post('/api/selections/:id/column-suggestion', async (req, reply) => {
    const { id } = req.params as { id: Id };
    if (!selectionExists(id)) return fail(reply, 'Selection not found.', 404);
    const body = req.body as { question?: unknown; hideOrigin?: unknown } | null;
    const question = String(body?.question ?? '').trim();
    if (!SOMETHING_TO_SEE.test(question) || question.length > MAX_QUESTION_LENGTH) {
      return fail(reply, 'Write your question first: the columns are suggested for it.');
    }
    try {
      return reply.send({ suggestion: await suggestColumns(id, question, body?.hideOrigin === true) });
    } catch (err) {
      return fail(reply, err, 502);
    }
  });
}
