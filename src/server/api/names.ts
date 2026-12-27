// The routes that rename collections and selections.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { renameCollection, renameSelection } from '../db/names.js';
import type { Id } from '../../shared/types.js';
import { fail } from '../http/fail.js';
import { nameField } from '../http/nameField.js';

const body = z.object({ name: nameField });

export function registerNames(app: FastifyInstance): void {
  for (const [path, what, rename] of [
    ['collections', 'Collection', renameCollection],
    ['selections', 'Selection', renameSelection],
  ] as const) {
    app.patch(`/api/${path}/:id`, async (req, reply) => {
      const parsed = body.safeParse(req.body ?? {});
      if (!parsed.success) return fail(reply, parsed.error.issues[0]!.message);
      if (!rename((req.params as { id: Id }).id, parsed.data.name || null)) return fail(reply, `${what} not found.`, 404);
      return reply.send({ ok: true });
    });
  }
}
