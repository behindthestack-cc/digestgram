// The routes of the walk topic.

import type { FastifyInstance } from 'fastify';
import * as db from '../db.js';
import { walkTopicCost } from '../walkTopicCost.js';
import type { Id } from '../../shared/types.js';
import { fail } from '../http/fail.js';

export function registerWalkTopic(app: FastifyInstance): void {
  app.get('/api/projects/:id/walk-topic-cost', async (req, reply) => {
    const project = db.getProject((req.params as { id: Id }).id);
    if (!project) return fail(reply, 'Project not found.', 404);
    return reply.send({ cost: await walkTopicCost(project) });
  });
}
