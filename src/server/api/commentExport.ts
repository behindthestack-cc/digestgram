// The export of a comment set (#126): one ZIP, always of the whole set.

import type { FastifyInstance } from 'fastify';
import { commentSetView } from '../db/comments.js';
import { commentSetFiles } from '../export/comments.js';
import { exportName } from '../export/name.js';
import type { Id } from '../../shared/types.js';
import { sendZip } from './export.js';
import { fail } from './shared.js';

export function registerCommentExport(app: FastifyInstance): void {
  app.get('/api/comments/:id/export', async (req, reply) => {
    const found = commentSetView((req.params as { id: Id }).id);
    if (!found) return fail(reply, 'Comment set not found.', 404);
    return sendZip(reply, exportName('comments', found.createdAt, 'comments'), commentSetFiles(found), found.createdAt);
  });
}
