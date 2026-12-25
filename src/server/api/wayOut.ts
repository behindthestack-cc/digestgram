// The routes of the way out of a scope check (#149).

import type { FastifyInstance } from 'fastify';
import { madeForOf } from '../scopeCheck/madeFor.js';
import { suggestCriteria } from '../scopeCheck/criteria.js';
import { collectionPrefill, criteriaAsk, selectionPrefill, wayOutOf } from '../scopeCheck/wayOut.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

const GONE = 'This check isn’t kept any more.';

export function registerWayOut(app: FastifyInstance): void {
  app.get('/api/scope-checks/:id/way-out', async (req, reply) => {
    const wayOut = await wayOutOf((req.params as { id: Id }).id);
    return wayOut ? reply.send({ wayOut }) : fail(reply, GONE, 404);
  });

  app.get('/api/scope-checks/:id/prefill', async (req, reply) => {
    const { id } = req.params as { id: Id };
    const prefill = collectionPrefill(id) ?? (await selectionPrefill(id));
    return prefill ? reply.send({ prefill }) : fail(reply, 'There is nothing to prepare from this check.', 404);
  });

  // The one request of a way out that costs money, made only by its own button.
  app.post('/api/scope-checks/:id/criteria', async (req, reply) => {
    const asked = criteriaAsk((req.params as { id: Id }).id);
    if (!asked) return fail(reply, 'There are no criteria to suggest for this check.', 404);
    const { way, base, question, columns, words } = asked;
    return reply.send({ suggestion: await suggestCriteria(way, base, question, columns, words) });
  });

  app.get('/api/selections/:id/made-for', async (req, reply) => reply.send({ madeFor: madeForOf((req.params as { id: Id }).id) }));
}
