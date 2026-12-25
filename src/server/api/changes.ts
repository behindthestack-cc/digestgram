// The routes that say what changed between two collections of a line (#163).

import type { FastifyInstance } from 'fastify';
import { compareCollections, lineCollections } from '../changes/compare.js';
import { collectionCalled } from '../combined/sides.js';
import { collectionRow, readAtOf } from '../combine/read.js';
import { z } from 'zod';
import { chooseGroup } from '../changes/choose.js';
import { groupOf } from '../changes/groups.js';
import { areOf, selectionChanges, selectionChoices } from '../changes/selections.js';
import { postPage } from '../db/postPages.js';
import { getDb, type Row } from '../sqlite.js';
import { isGroup } from '../../shared/changes.js';
import { parsePostQuery } from './postFilter.js';
import { nameField } from './names.js';
import type { FastifyReply } from 'fastify';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

export function registerChanges(app: FastifyInstance): void {
  /** The collections of its line that a collection can be compared with, the oldest first. */
  app.get('/api/collections/:id/changes', async (req, reply) => {
    const { id } = req.params as { id: Id };
    const row = collectionRow(id);
    if (!row) return fail(reply, 'Collection not found.', 404);
    const named = (other: Id) => ({ id: other, name: collectionCalled(other), readAt: readAtOf(collectionRow(other)!).readAt });
    return reply.send({ projectId: row.projectId, self: named(id), collections: lineCollections(id).map(named) });
  });

  app.get('/api/changes/:a/:b', async (req, reply) => {
    const { a, b } = req.params as { a: Id; b: Id };
    const compared = await comparedOf(a, b, reply);
    return compared ? reply.send({ changes: compared.changes, selections: selectionChoices(compared) }) : reply;
  });

  app.get('/api/changes/:a/:b/posts', async (req, reply) => {
    const { a, b } = req.params as { a: Id; b: Id };
    const query = req.query as Record<string, string | undefined>;
    const key = query.group ?? '';
    if (!isGroup(key)) return fail(reply, 'There is no such group.');
    // Its `group` is the comparison's, not the filter of two selections.
    const q = parsePostQuery({ ...query, group: undefined }, 'collection');
    if (!q.ok) return fail(reply, q.error);
    const compared = await comparedOf(a, b, reply);
    if (!compared) return reply;
    const found = groupOf(compared, key, pairOf(query));
    if (!found.ok) return fail(reply, found.error);
    const page = postPage({ collectionId: found.group.collectionId, only: found.group.ids }, q.filter, q);
    return reply.send({ page, collectionId: found.group.collectionId, ...(key === 'edited' ? { before: earlierTexts(compared, page.posts) } : {}) });
  });

  app.get('/api/changes/:a/:b/selections', async (req, reply) => {
    const { a, b } = req.params as { a: Id; b: Id };
    const pair = pairOf(req.query as Record<string, string | undefined>);
    const compared = await comparedOf(a, b, reply);
    if (!compared) return reply;
    if (!pair || !areOf(compared, ...pair)) return fail(reply, 'Choose one selection of each of the two collections.');
    return reply.send({ selections: await selectionChanges(compared, ...pair) });
  });

  app.post('/api/changes/:a/:b/selections', async (req, reply) => {
    const { a, b } = req.params as { a: Id; b: Id };
    const body = z.object({ group: z.string(), name: nameField.optional(), first: z.string().optional(), second: z.string().optional() }).safeParse(req.body ?? {});
    if (!body.success) return fail(reply, body.error.issues[0]!.message);
    if (!isGroup(body.data.group)) return fail(reply, 'There is no such group.');
    const compared = await comparedOf(a, b, reply);
    if (!compared) return reply;
    const made = chooseGroup(compared, body.data.group, body.data.name, pairOf(body.data));
    return made.ok ? reply.code(201).send({ selectionId: made.selectionId, posts: made.posts }) : fail(reply, made.error);
  });
}

async function comparedOf(a: Id, b: Id, reply: FastifyReply) {
  const result = await compareCollections(a, b);
  return result.ok ? result.compared : void fail(reply, result.error, result.status);
}

const pairOf = ({ first, second }: { first?: string; second?: string }): [Id, Id] | undefined => (first && second ? [first, second] : undefined);

/** The earlier text of each edited post of a page, by its channel and message number. */
function earlierTexts(compared: Parameters<typeof groupOf>[0], posts: { channelTgId: string; msgId: number }[]): Record<string, string> {
  const earlier = new Map(compared.earlier.reading.posts.map((p) => [`${p.channel}:${p.msgId}`, p.text]));
  return Object.fromEntries(posts.map((p) => [`${p.channelTgId}:${p.msgId}`, earlier.get(`${p.channelTgId}:${p.msgId}`) ?? '']));
}
