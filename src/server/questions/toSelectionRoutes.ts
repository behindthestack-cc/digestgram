// The route that makes a selection from findings (#113). Questions on cited posts are a part of the
// question's own routes.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { chooseFromFindings } from './toSelection.js';
import type { Id } from '../../shared/types.js';
import { nameField } from '../http/nameField.js';
import { fail } from '../http/fail.js';

const body = z
  .strictObject({
    ids: z.array(z.number().int().positive()).optional(),
    filter: z.string().max(20_000).optional(),
    name: nameField.optional(),
  })
  .refine((b) => (b.ids === undefined) !== (b.filter === undefined), 'Send the marked findings or a filter.');

export function registerFollowUp(app: FastifyInstance): void {
  app.post('/api/analyses/:id/selection', async (req, reply) => {
    const parsed = body.safeParse(req.body ?? {});
    if (!parsed.success) return fail(reply, parsed.error.issues[0]!.message);
    const made = chooseFromFindings((req.params as { id: Id }).id, parsed.data);
    if (!made.ok) return fail(reply, made.error, made.status);
    const { ok: _ok, ...result } = made;
    return reply.code(201).send(result);
  });
}
