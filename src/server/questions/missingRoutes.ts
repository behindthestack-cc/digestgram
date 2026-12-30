// The routes of the parts of a question that weren't read (#109): what reading them costs, and reading them.

import type { FastifyInstance } from 'fastify';
import { missingUnusable, readingCost, startReadJob } from './missing.js';
import type { Id } from '../../shared/types.js';
import { fail } from '../http/fail.js';

export function registerMissingParts(app: FastifyInstance): void {
  app.get('/api/analyses/:id/missing-parts', async (req, reply) => {
    const cost = await readingCost((req.params as { id: Id }).id);
    if (!cost.ok) return fail(reply, cost.error, cost.status);
    const { ok: _, ...shown } = cost;
    return reply.send(shown);
  });

  app.post('/api/analyses/:id/missing-parts', async (req, reply) => {
    const { id } = req.params as { id: Id };
    const unusable = await missingUnusable(id);
    if (unusable) return fail(reply, unusable);
    const started = startReadJob(id);
    if (!started.ok) return fail(reply, started.error, started.status);
    return reply.code(202).send({ runId: started.runId });
  });
}
