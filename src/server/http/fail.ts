// What the route files share.

import type { FastifyReply } from 'fastify';
import { paidUsage } from '../usage.js';
import { errorMessage } from '../util.js';
import { spentOf } from '../../shared/subscription.js';

export function fail(reply: FastifyReply, err: unknown, status = 400) {
  const message = errorMessage(err);
  // A model that answered, but not usably, was still paid for: the wizard adds its cost to the planner spend.
  const paid = paidUsage(err);
  return reply.code(status).send({ error: message, ...(paid ? spentOf(paid) : {}) });
}
