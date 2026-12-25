// The API's front: the app, its body parser and error handler. The routes are in ./api/.

import Fastify, { type FastifyInstance } from 'fastify';
import { registerAnalyses } from './api/analyses.js';
import { registerCollections } from './api/collections.js';
import { registerCommentExport } from './api/commentExport.js';
import { registerCommentFinding } from './api/commentFinding.js';
import { registerCommentJudging } from './api/commentJudging.js';
import { registerComments } from './api/comments.js';
import { registerChanges } from './api/changes.js';
import { registerCombine } from './api/combine.js';
import { registerCompare } from './api/compare.js';
import { registerDeletion } from './api/deletion.js';
import { registerNames } from './api/names.js';
import { registerMerge } from './api/merge.js';
import { registerFindingNews } from './api/findingNews.js';
import { registerFindings } from './api/findings.js';
import { registerDigestPrompt } from './api/digestPrompt.js';
import { registerDigests } from './api/digests.js';
import { registerExport } from './api/export.js';
import { registerFollowUp } from './api/followUp.js';
import { registerNewSelection } from './api/newSelection.js';
import { registerPlanner } from './api/planner.js';
import { registerProjects } from './api/projects.js';
import { registerPrompts } from './api/prompts.js';
import { registerMissingParts } from './api/missingParts.js';
import { registerQuestionForm } from './api/questionForm.js';
import { registerQuestions } from './api/questions.js';
import { registerRefresh } from './api/refresh.js';
import { registerRuns } from './api/runs.js';
import { registerScopeChecks } from './api/scopeChecks.js';
import { registerWayOut } from './api/wayOut.js';
import { registerSelections } from './api/selections.js';
import { registerTrials } from './api/trials.js';
import { registerWalkTopic } from './api/walkTopic.js';
import { registerSecretsMask, registerSetup } from './api/setup.js';
import { errorMessage } from './util.js';

/** The routes of each app that was built, for what has to know all of them, such as a test that looks into every answer. */
export const routesOf = new WeakMap<FastifyInstance, { method: string; url: string }[]>();

export function buildApp(): FastifyInstance {
  const app = Fastify({ logger: false, bodyLimit: 2 * 1024 * 1024 });
  const routes: { method: string; url: string }[] = [];
  routesOf.set(app, routes);
  app.addHook('onRoute', (route) => {
    for (const method of [route.method].flat()) routes.push({ method, url: route.url });
  });

  // Answers hold people's comments, and a copy on the browser's disk would outlast their deletion.
  app.addHook('onRequest', async (req, reply) => {
    if (req.url.startsWith('/api/')) reply.header('cache-control', 'no-store');
  });

  // A bodyless POST is legitimate here ("start run", "cancel", "verify", "logout"). Fastify's
  // default JSON parser rejects an empty body with a 400, so treat it as an empty object.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    const text = (body as string).trim();
    if (text === '') return done(null, {});
    try {
      done(null, JSON.parse(text));
    } catch {
      const err = new Error('Body is not valid JSON.') as Error & { statusCode?: number };
      err.statusCode = 400;
      done(err, undefined);
    }
  });

  registerSetup(app);
  registerPlanner(app);
  registerProjects(app);
  registerRuns(app);
  registerNewSelection(app);
  registerAnalyses(app);
  registerQuestions(app);
  registerFindings(app);
  registerFollowUp(app);
  registerMissingParts(app);
  registerQuestionForm(app);
  registerPrompts(app);
  registerTrials(app);
  registerScopeChecks(app);
  registerWayOut(app);
  registerDigests(app);
  registerDigestPrompt(app);
  registerExport(app);
  registerCollections(app);
  registerSelections(app);
  registerCompare(app);
  registerCombine(app);
  registerChanges(app);
  registerFindingNews(app);
  registerMerge(app);
  registerWalkTopic(app);
  registerDeletion(app);
  registerComments(app);
  registerCommentFinding(app);
  registerCommentExport(app);
  registerCommentJudging(app);
  registerNames(app);
  registerRefresh(app);
  registerSecretsMask(app);

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    // Respect the status the error carries (400 for a bad body, 413 for too large, …) and
    // only treat genuinely unexpected failures as 500s.
    const status = typeof err.statusCode === 'number' && err.statusCode >= 400 ? err.statusCode : 500;
    if (status >= 500) console.error('[api]', err);
    reply.code(status).send({ error: errorMessage(err) });
  });

  return app;
}
