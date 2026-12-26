// The routes for working with a question's findings (#108): excluding them by hand, writing the
// answer again, and the stored post behind one.

import type { FastifyInstance, FastifyReply } from 'fastify';
import { findingPost, setExcluded } from '../db/findings.js';
import { storedAnalysis } from '../db/questions.js';
import { BUSY } from '../questions/job.js';
import { rewriteCost, startRewriteJob } from '../questions/rewrite.js';
import { MAX_REASON_LENGTH } from '../../shared/questions.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

function change(reply: FastifyReply, id: Id, body: unknown, excluded: boolean) {
  const view = storedAnalysis(id);
  if (!view) return fail(reply, 'Analysis not found.', 404);
  // While posts are read the numbers move, and an answer that is being written has its findings already.
  if (view.status === 'running') return fail(reply, BUSY, 409);
  const { numbers, reason } = (body ?? {}) as { numbers?: unknown; reason?: unknown };
  if (!Array.isArray(numbers) || !numbers.every((n) => Number.isInteger(n) && n > 0)) return fail(reply, 'Send the numbers of the findings.');
  if (reason !== undefined && (typeof reason !== 'string' || reason.trim().length > MAX_REASON_LENGTH)) {
    return fail(reply, `A reason has at most ${MAX_REASON_LENGTH} characters.`);
  }
  return reply.send({ changed: setExcluded(id, numbers as number[], excluded, excluded ? ((reason as string | undefined)?.trim() ?? null) : null) });
}

export function registerFindings(app: FastifyInstance): void {
  app.post('/api/analyses/:id/findings/exclude', async (req, reply) => change(reply, (req.params as { id: Id }).id, req.body, true));
  app.post('/api/analyses/:id/findings/include', async (req, reply) => change(reply, (req.params as { id: Id }).id, req.body, false));

  app.get('/api/analyses/:id/findings/:number/post', async (req, reply) => {
    const { id, number } = req.params as { id: Id; number: string };
    const post = findingPost(id, Number(number));
    return post ? reply.send({ post }) : fail(reply, 'There is no stored post for this finding.', 404);
  });

  app.get('/api/analyses/:id/rewrite', async (req, reply) => {
    const cost = await rewriteCost((req.params as { id: Id }).id);
    return cost.ok ? reply.send({ costUsd: cost.costUsd, costHighUsd: cost.costHighUsd }) : fail(reply, 'Analysis not found.', 404);
  });

  app.post('/api/analyses/:id/rewrite', async (req, reply) => {
    const started = startRewriteJob((req.params as { id: Id }).id);
    if (!started.ok) return fail(reply, started.error, started.status);
    return reply.code(202).send({ runId: started.runId, analysisId: started.analysisId });
  });
}
