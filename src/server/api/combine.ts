// The routes of combining two selections: what would come of it, and the start (#160).

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { startCombine } from '../combined/job.js';
import { combinePreview } from '../combined/preview.js';
import { choiceProblem, sidesOf } from '../combined/refuse.js';
import { COMBINE_OPERATIONS } from '../../shared/combine.js';
import { shortNamesProblem, tidyShortName } from '../../shared/shortNames.js';
import { nameField } from './names.js';
import { fail } from './shared.js';

const pair = z.object({ first: z.string(), second: z.string() });
const twoNames = z.tuple([z.string(), z.string()]);
const startBody = pair.extend({
  operation: z.enum(COMBINE_OPERATIONS),
  names: twoNames,
  collectionNames: twoNames.optional(),
  name: nameField.optional(),
});

export function registerCombine(app: FastifyInstance): void {
  app.post('/api/combine/preview', async (req, reply) => {
    const body = pair.safeParse(req.body ?? {});
    if (!body.success) return fail(reply, body.error.issues[0]!.message);
    const found = sidesOf(body.data.first, body.data.second);
    if (!found.ok) return fail(reply, found.error, found.status);
    return reply.send({ preview: combinePreview(...found.sides) });
  });

  app.post('/api/combine', async (req, reply) => {
    const body = startBody.safeParse(req.body ?? {});
    if (!body.success) return fail(reply, body.error.issues[0]!.message);
    const { first, second, operation, name } = body.data;
    const found = sidesOf(first, second);
    if (!found.ok) return fail(reply, found.error, found.status);
    const names = body.data.names.map(tidyShortName) as [string, string];
    const unusable = shortNamesProblem(names, 'selection');
    if (unusable) return fail(reply, unusable);
    const preview = combinePreview(...found.sides);
    const why = choiceProblem(operation, found.sides, preview.sizes);
    if (why) return fail(reply, why);
    const collectionNames = (body.data.collectionNames?.map(tidyShortName) ?? preview.merge?.shortNames ?? ['', '']) as [string, string];
    if (preview.merge?.needed) {
      const problem = shortNamesProblem(collectionNames, 'collection');
      if (problem) return fail(reply, problem);
    }
    return reply.code(202).send({ runId: startCombine({ sides: found.sides, operation, names, collectionNames, name }) });
  });
}
