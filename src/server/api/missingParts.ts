// The routes of the parts of a question that weren't read (#109): what reading them costs, and reading them.

import type { FastifyInstance } from 'fastify';
import { readingCost, startReadJob } from '../questions/missing.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

export function registerMissingParts(app: FastifyInstance): void {
  app.get('/api/analyses/:id/missing-parts', async (req, reply) => {
    const cost = await readingCost((req.params as { id: Id }).id);
    if (!cost.ok) return fail(reply, cost.error, cost.status);
    return reply.send({ costUsd: cost.costUsd, costHighUsd: cost.costHighUsd });
  });

  app.post('/api/analyses/:id/missing-parts', async (req, reply) => {
    const started = startReadJob((req.params as { id: Id }).id);
    if (!started.ok) return fail(reply, started.error, started.status);
    return reply.code(202).send({ runId: started.runId });
  });
}
