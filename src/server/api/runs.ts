// The routes that read runs, follow them and cancel them. Starting one is in ./startRun.ts.

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import * as db from '../db.js';
import { replay, subscribe, cancelRun } from '../runs.js';
import { WRITING_PHASES } from '../../shared/runPhases.js';
import type { Id } from '../../shared/types.js';
import { fail } from '../http/fail.js';

export function registerRuns(app: FastifyInstance): void {
  // ---------------------------------------------------------------- runs
  /** The channels and edges of the collection a run wrote into; empty for an unknown run. */
  const walkOf = (runId: Id) => {
    const collectionId = db.collectionOfRun(runId);
    return { channels: db.listChannels(collectionId), edges: db.listEdges(collectionId) };
  };

  /** An open event connection is taken over from the app, so closing it would wait without end. */
  const streams = new Set<() => void>();
  app.addHook('preClose', async () => {
    for (const end of streams) end();
  });

  app.get('/api/runs', async (req, reply) => {
    const projectId = (req.query as { projectId?: string }).projectId;
    return reply.send({ runs: db.listRuns(projectId) });
  });

  app.get('/api/runs/:id', async (req, reply) => {
    const run = db.getRun((req.params as { id: Id }).id);
    if (!run) return fail(reply, 'Run not found.', 404);
    return reply.send({ run, ...walkOf(run.id) });
  });

  app.get('/api/runs/:id/channels', async (req, reply) => {
    return reply.send(walkOf((req.params as { id: Id }).id));
  });

  app.get('/api/runs/:id/posts', async (req, reply) => {
    const id = (req.params as { id: Id }).id;
    const q = req.query as { stage?: string; channel?: string; limit?: string };
    const stage = (['all', 'prefilter', 'jev', 'llm'].includes(q.stage ?? '') ? q.stage : 'all') as
      | 'all'
      | 'prefilter'
      | 'jev'
      | 'llm';
    // A parameter given twice arrives as a list.
    const asked: unknown = q.limit ?? '300';
    const limit = typeof asked === 'string' && /^\d+$/.test(asked) ? Number(asked) : 0;
    if (limit < 1 || !Number.isSafeInteger(limit)) return fail(reply, '"limit" must be a whole number from 1.');
    return reply.send({
      posts: db.listPosts(db.selectionOfRun(id), {
        stage,
        channelTgId: q.channel,
        limit,
        analysisId: db.analysisOfRun(id),
      }),
    });
  });

  app.post('/api/runs/:id/cancel', async (req, reply) => {
    const id = (req.params as { id: Id }).id;
    const run = db.getRun(id);
    if (!run) return fail(reply, 'Run not found.', 404);
    if (run.status !== 'running') return fail(reply, 'This run is no longer running.');
    // Here and not in cancelRun: a refresh and a scope check stop their own runs in any phase.
    if (WRITING_PHASES.includes(run.phase)) {
      return fail(reply, "The writer has started, so this digest can't be cancelled any more.");
    }
    if (!cancelRun(id)) return fail(reply, "This server isn't working on this run, so there is nothing to cancel.");
    return reply.send({ ok: true });
  });

  app.get('/api/runs/:id/events', (req: FastifyRequest, reply: FastifyReply) => {
    const id = (req.params as { id: Id }).id;
    const after = Number((req.query as { after?: string }).after ?? 0);
    // Before the head of the stream: after it there is no status left to answer with.
    if (!db.getRun(id)) return fail(reply, 'Run not found.', 404);
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    reply.hijack();
    const send = (payload: unknown) => {
      if (!reply.raw.writableEnded) reply.raw.write(`data: ${JSON.stringify(payload)}\n\n`);
    };
    replay(id, send, Number.isFinite(after) ? after : 0);
    const unsubscribe = subscribe(id, send);
    const ping = setInterval(() => {
      if (!reply.raw.writableEnded) reply.raw.write(': ping\n\n');
    }, 15000);
    const { socket } = req.raw;
    const end = () => reply.raw.end(() => socket.destroy());
    streams.add(end);
    req.raw.on('close', () => {
      streams.delete(end);
      clearInterval(ping);
      unsubscribe();
    });
  });
}
