// The routes of the analyses: writing a digest from a selection, and what a digest was made from.

import type { FastifyInstance } from 'fastify';
import { digestModelLimit, startDigestJob } from '../analyses/job.js';
import * as db from '../db.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

export function registerAnalyses(app: FastifyInstance): void {
  app.post('/api/selections/:id/digests', async (req, reply) => {
    const length = (req.body as { length?: unknown } | null | undefined)?.length;
    const { id } = req.params as { id: Id };
    const started = startDigestJob(id, length, await digestModelLimit(id, length));
    if (!started.ok) return fail(reply, started.error, started.error === 'Selection not found.' ? 404 : 400);
    return reply.code(202).send({ runId: started.runId });
  });

  app.get('/api/digests/:id/made-from', async (req, reply) => {
    const { id } = req.params as { id: Id };
    if (!db.getDigest(id)) return fail(reply, 'Digest not found.', 404);
    return reply.send({ madeFrom: db.madeFromOfDigest(id) });
  });
}
