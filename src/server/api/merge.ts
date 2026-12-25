// The routes of merging collections: the overlap, and the start.

import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import * as db from '../db.js';
import { startMerge } from '../combine/job.js';
import { mergePreview } from '../combine/overview.js';
import { collectionRow, type CollectionRow } from '../combine/read.js';
import { MAX_SHORT_NAME } from '../../shared/merge.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

const previewBody = z.object({ collections: z.array(z.string()).max(50) });
const startBody = z.object({ collections: z.array(z.object({ id: z.string(), name: z.string() })).max(50) });

/** The collections to merge, or why they can't be. */
function sourcesOf(projectId: Id, ids: Id[], reply: FastifyReply): CollectionRow[] | undefined {
  if (!db.getProject(projectId)) return void fail(reply, 'Project not found.', 404);
  if (ids.length < 2) return void fail(reply, 'Choose two or more collections to merge.');
  if (new Set(ids).size < ids.length) return void fail(reply, 'One collection was chosen twice. Each collection can be a part only once.');
  const rows: CollectionRow[] = [];
  for (const id of ids) {
    const row = collectionRow(id);
    if (!row) return void fail(reply, 'Collection not found.', 404);
    if (row.projectId !== projectId) {
      return void fail(reply, 'Only collections of one project can be merged: a project is one investigation, and this one belongs to another project.');
    }
    if (row.status === 'being_made') return void fail(reply, 'A collection that is still being made can’t be merged. Wait until it is done.');
    rows.push(row);
  }
  return rows;
}

/** Why the short names can't be used; null when they can. */
function badNames(names: string[]): string | null {
  if (names.some((n) => n === '')) return 'Give each part a short name.';
  if (names.some((n) => [...n].length > MAX_SHORT_NAME)) return `A short name can have at most ${MAX_SHORT_NAME} characters.`;
  if (new Set(names.map((n) => n.toLowerCase())).size < names.length) return 'Give each part a different short name; capitals don’t make them different.';
  return null;
}

export function registerMerge(app: FastifyInstance): void {
  app.post('/api/projects/:id/merge/preview', async (req, reply) => {
    const body = previewBody.safeParse(req.body ?? {});
    if (!body.success) return fail(reply, body.error.issues[0]!.message);
    const rows = sourcesOf((req.params as { id: Id }).id, body.data.collections, reply);
    return rows ? reply.send({ preview: mergePreview(rows) }) : reply;
  });

  app.post('/api/projects/:id/merge', async (req, reply) => {
    const body = startBody.safeParse(req.body ?? {});
    if (!body.success) return fail(reply, body.error.issues[0]!.message);
    const { id } = req.params as { id: Id };
    const rows = sourcesOf(id, body.data.collections.map((c) => c.id), reply);
    if (!rows) return reply;
    const names = body.data.collections.map((c) => c.name.trim());
    const why = badNames(names);
    if (why) return fail(reply, why);
    return reply.code(202).send({ runId: startMerge(id, rows.map((row, i) => ({ row, shortName: names[i]! }))) });
  });
}
