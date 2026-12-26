// The export of a digest and of a question's analysis: one ZIP each (#115).

import type { FastifyInstance, FastifyReply } from 'fastify';
import * as db from '../db.js';
import { analysisView, findingsOf } from '../questions/view.js';
import { digestFiles } from '../export/digest.js';
import { storedChangeAnswers } from '../findingNews/answer.js';
import { newsOf } from '../findingNews/compare.js';
import { exportName } from '../export/name.js';
import { questionFiles } from '../export/question.js';
import { makeZip } from '../export/zip.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

/** Control characters that a model wrote make a file unreadable for other programs: Python takes no CSV with a NUL. */
const printable = (text: string): string => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '\ufffd');

export async function sendZip(reply: FastifyReply, name: string, files: Record<string, string>, createdAt: string) {
  const zip = await makeZip(
    Object.entries(files).map(([file, text]) => ({ name: file, data: Buffer.from(printable(text), 'utf8') })),
    new Date(createdAt),
  );
  return reply.type('application/zip').header('content-disposition', `attachment; filename="${name}"`).send(zip);
}

export function registerExport(app: FastifyInstance): void {
  app.get('/api/analyses/:id/export', async (req, reply) => {
    const { id } = req.params as { id: Id };
    const analysis = analysisView(id);
    if (!analysis) return fail(reply, 'Analysis not found.', 404);
    const run = analysis.runId ? db.getRun(analysis.runId) : null;
    const compared = await newsOf(id, (req.query as { since?: string }).since);
    if (!compared.ok) return fail(reply, compared.error, compared.status);
    const more = { news: compared.news, changes: storedChangeAnswers(id) };
    return sendZip(reply, exportName(analysis.question, analysis.createdAt, 'question'), questionFiles(analysis, findingsOf(id), run, more), analysis.createdAt);
  });

  app.get('/api/digests/:id/export', async (req, reply) => {
    const digest = db.getDigest((req.params as { id: Id }).id);
    if (!digest) return fail(reply, 'Digest not found.', 404);
    return sendZip(reply, exportName(digest.projectName, digest.createdAt, 'digest'), digestFiles(digest), digest.createdAt);
  });
}
