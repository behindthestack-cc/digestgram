// The routes of what is new in the findings of a repeated analysis (#164), and of writing it down.

import type { FastifyInstance } from 'fastify';
import { changeRuns } from '../db/changeAnswers.js';
import { nearestBefore } from '../db/refreshLine.js';
import { getDb, type Row } from '../sqlite.js';
import { changeCost, startChangeAnswer, storedChangeAnswers } from '../findingNews/answer.js';
import { newsOf } from '../findingNews/compare.js';
import { versionsOf } from '../findingNews/versions.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

export function registerFindingNews(app: FastifyInstance): void {
  app.get('/api/analyses/:id/news', async (req, reply) => {
    const { since } = req.query as { since?: string };
    const { id } = req.params as { id: Id };
    const result = await newsOf(id, since);
    if (!result.ok) return fail(reply, result.error, result.status);
    return reply.send({ news: result.news?.view ?? null, answers: storedChangeAnswers(id), runs: changeRuns(id) });
  });

  /** Both versions of the text that a finding of either of the two analyses is from. */
  app.get('/api/analyses/:id/news/versions', async (req, reply) => {
    const { since = '', of, finding } = req.query as { since?: string; of?: string; finding?: string };
    const found = versionsOf((req.params as { id: Id }).id, since, of === 'before' ? 'before' : 'now', Number(finding));
    return found ? reply.send(found) : fail(reply, 'The two versions aren’t there.', 404);
  });

  app.get('/api/analyses/:id/news/answer', async (req, reply) => {
    const { since } = req.query as { since?: string };
    const cost = await changeCost((req.params as { id: Id }).id, since);
    // Every repeated analysis asks for it: with nothing new this is the answer, and no error in the browser's log.
    if (!cost.ok) return cost.nothing ? reply.send({ nothing: cost.error }) : fail(reply, cost.error, cost.status);
    const { ok: _, ...shown } = cost;
    return reply.send(shown);
  });

  app.post('/api/analyses/:id/news/answer', async (req, reply) => {
    const { since } = (req.body ?? {}) as { since?: unknown };
    const started = await startChangeAnswer((req.params as { id: Id }).id, typeof since === 'string' ? since : undefined);
    if (!started.ok) return fail(reply, started.error, started.status);
    return reply.code(202).send({ runId: started.runId });
  });

  /** Where a digest of a refreshed collection leads instead: what changed in the posts. */
  app.get('/api/digests/:id/changes', async (req, reply) => {
    const { id } = req.params as { id: Id };
    const row = getDb()
      .prepare('SELECT s.collection_id FROM digests g JOIN analyses a ON a.id = g.analysis_id JOIN selections s ON s.id = a.selection_id WHERE g.id = ?')
      .get(id) as Row | undefined;
    if (!row) return fail(reply, 'Digest not found.', 404);
    const now = row.collection_id as Id;
    const before = nearestBefore('collection', now);
    return reply.send({ changes: before ? { before, now } : null });
  });
}
