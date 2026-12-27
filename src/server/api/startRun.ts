// The route that starts a run. It stands apart from the routes that read runs, for it brings the whole walk with it.

import type { FastifyInstance } from 'fastify';
import { startRun } from '../runNow.js';
import type { Id } from '../../shared/types.js';
import { fail } from '../http/fail.js';

export function registerStartRun(app: FastifyInstance): void {
  app.post('/api/projects/:id/runs', async (req, reply) => {
    try {
      const body = req.body as { lookbackHours?: unknown; thenRun?: unknown; digestLength?: unknown } | null | undefined;
      const { lookbackHours, thenRun, digestLength } = body ?? {};
      const res = await startRun((req.params as { id: Id }).id, { lookbackHours, thenRun, digestLength });
      return reply.code(202).send(res);
    } catch (err) {
      return fail(reply, err);
    }
  });
}
