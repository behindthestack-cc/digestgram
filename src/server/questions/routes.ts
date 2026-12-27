// The routes of questions asked of a selection: starting one, its page, its findings and the lists.

import type { FastifyInstance } from 'fastify';
import * as db from '../db.js';
import { analysisView, findingsOf } from './view.js';
import { questionsOf, storedAnalysis } from '../db/questions.js';
import { prepareQuestion, startAnswerJob, startQuestion, type StartCheck } from './job.js';
import { parseQuestion } from './request.js';
import { selectionExists } from '../db/overview.js';
import type { AnalysisView, FindingView } from '../../shared/questions.js';
import type { Id } from '../../shared/types.js';
import { fail } from '../http/fail.js';

/** The routes, with the start of the scope check that goes beside a question handed in: the check stands above the questions. */
export const registerQuestions = (startCheck: StartCheck) => (app: FastifyInstance): void => {
  app.post('/api/selections/:id/analyses', async (req, reply) => {
    const { id } = req.params as { id: Id };
    if (!selectionExists(id)) return fail(reply, 'Selection not found.', 404);
    const parsed = parseQuestion(req.body);
    if (!parsed.ok) return fail(reply, parsed.error);
    const prepared = await prepareQuestion(id, parsed.question);
    if (!prepared.ok) return fail(reply, prepared.error);
    const started = startQuestion(prepared, startCheck);
    if (!started.ok) return fail(reply, started.error);
    return reply.code(202).send({ runId: started.runId, analysisId: started.analysisId });
  });

  app.get('/api/selections/:id/analyses', async (req, reply) => {
    const { id } = req.params as { id: Id };
    if (!selectionExists(id)) return fail(reply, 'Selection not found.', 404);
    return reply.send({ analyses: questionsOf({ selectionId: id }) });
  });

  app.get('/api/projects/:id/analyses', async (req, reply) => {
    const { id } = req.params as { id: Id };
    if (!db.getProject(id)) return fail(reply, 'Project not found.', 404);
    return reply.send({ analyses: questionsOf({ projectId: id }) });
  });

  app.get('/api/analyses/:id', async (req, reply) => {
    const analysis = analysisView((req.params as { id: Id }).id);
    if (!analysis) return fail(reply, 'Analysis not found.', 404);
    return reply.send({ analysis } satisfies { analysis: AnalysisView });
  });

  /** Asks the reconciler alone, for an analysis whose answer is missing. */
  app.post('/api/analyses/:id/answer', async (req, reply) => {
    const started = startAnswerJob((req.params as { id: Id }).id);
    if (!started.ok) return fail(reply, started.error, started.status);
    return reply.code(202).send({ runId: started.runId });
  });

  app.get('/api/analyses/:id/findings', async (req, reply) => {
    const { id } = req.params as { id: Id };
    if (!storedAnalysis(id)) return fail(reply, 'Analysis not found.', 404);
    return reply.send({ findings: findingsOf(id) } satisfies { findings: FindingView[] });
  });
};
