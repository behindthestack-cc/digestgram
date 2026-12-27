// The routes that rename collections and selections.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { renameCollection, renameSelection } from '../db/names.js';
import { MAX_NAME_LENGTH } from '../../shared/names.js';
import type { Id } from '../../shared/types.js';
import { fail } from '../http/fail.js';

const SOMETHING_TO_SEE = /[^\p{C}\p{Z}]/u;

/** A name as it is stored; empty for none, also when it holds only characters that can't be seen, such as joiners. */
export const nameField = z
  .string({ error: 'Send a name; an empty one brings the made name back.' })
  .trim()
  .max(MAX_NAME_LENGTH, `A name has at most ${MAX_NAME_LENGTH} characters.`)
  .transform((name) => (SOMETHING_TO_SEE.test(name) ? name : ''));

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
