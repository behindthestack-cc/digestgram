// The routes of trials of a question (#110).

import type { FastifyInstance } from 'fastify';
import { selectionExists } from '../db/overview.js';
import { parseTrial } from '../questions/request.js';
import { prepareTrial, startTrial, trialView } from '../questions/trial.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

export function registerTrials(app: FastifyInstance): void {
  app.post('/api/selections/:id/trials', async (req, reply) => {
    const { id } = req.params as { id: Id };
    if (!selectionExists(id)) return fail(reply, 'Selection not found.', 404);
    const parsed = parseTrial(req.body);
    if (!parsed.ok) return fail(reply, parsed.error);
    const prepared = await prepareTrial(id, parsed.question);
    if (!prepared.ok) return fail(reply, prepared.error);
    const started = startTrial(prepared);
    if (!started.ok) return fail(reply, started.error);
    return reply.code(202).send({ runId: started.runId, trialId: started.trialId });
  });

  app.get('/api/trials/:id', async (req, reply) => {
    const trial = trialView((req.params as { id: Id }).id);
    if (!trial) return fail(reply, 'This trial isn’t kept any more.', 404);
    return reply.send({ trial });
  });
}
