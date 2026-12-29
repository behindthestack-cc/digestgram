// The routes of refreshing a collection (#161): the plan, the start, the steps, and the line.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import * as db from '../db.js';
import { insertRefresh, refreshIdsOf } from '../db/refresh.js';
import { refreshesMadeOf, refreshOf } from '../db/refreshLine.js';
import { brokenWalk, cancelRefresh, drive, goOn, readRefresh, stateOf, type Refresh } from './chain.js';
import { planRefresh } from './plan.js';
import type { CollectionLine, RefreshView } from '../../shared/refresh.js';
import type { Id } from '../../shared/types.js';
import { fail } from '../http/fail.js';

const ids = z.array(z.string()).max(1000);
const choiceBody = z.object({
  channels: z.enum(['again', 'same']).default('again'),
  window: z.enum(['same', 'since']).default('same'),
  models: z.enum(['current', 'original']).optional(),
  ticked: ids.optional(),
  comments: ids.optional(),
});

function view(refresh: Refresh): RefreshView {
  return {
    id: refresh.id,
    projectId: refresh.projectId,
    projectName: db.getProject(refresh.projectId)?.name,
    of: { ...refresh.plan.of, there: db.collectionStatus(refresh.plan.of.id) !== null },
    choice: refresh.plan.choice,
    state: stateOf(refresh),
    createdAt: refresh.createdAt,
    steps: refresh.steps.map((s, i) => ({
      number: i + 1,
      kind: s.kind,
      label: s.label,
      state: s.state,
      runId: s.runId,
      result: s.result,
      error: s.error,
      price: s.state === 'asking' ? { shownUsd: s.shownHighUsd, nowUsd: s.asked!.nowUsd, nowHighUsd: s.asked!.nowHighUsd } : null,
      notes: s.notes,
      ...(brokenWalk(s) === null ? {} : { walkBrokeOff: true }),
    })),
  };
}

export function registerRefresh(app: FastifyInstance): void {
  app.post('/api/collections/:id/refresh/preview', async (req, reply) => {
    const body = choiceBody.safeParse(req.body ?? {});
    if (!body.success) return fail(reply, body.error.issues[0]!.message);
    const planned = await planRefresh((req.params as { id: Id }).id, body.data);
    return planned.ok ? reply.send(planned.preview) : fail(reply, planned.error, planned.status);
  });

  app.post('/api/collections/:id/refresh', async (req, reply) => {
    const { id } = req.params as { id: Id };
    const body = choiceBody.safeParse(req.body ?? {});
    if (!body.success) return fail(reply, body.error.issues[0]!.message);
    const planned = await planRefresh(id, body.data);
    if (!planned.ok) return fail(reply, planned.error, planned.status);
    const unusable = body.data.models === 'original' ? planned.preview.sources?.original.why : null;
    if (unusable) return fail(reply, unusable);
    // Asked here again, with nothing awaited before the refresh is stored and going.
    const going = refreshIdsOf(id)
      .map(readRefresh)
      .some((r) => r && ['running', 'asking'].includes(stateOf(r)));
    if (going) return fail(reply, 'This collection is being refreshed already.', 409);
    const refreshId = insertRefresh(planned.projectId, id, { of: planned.of, choice: body.data }, planned.steps);
    drive(refreshId);
    return reply.code(202).send({ refreshId });
  });

  app.get('/api/refreshes/:id', async (req, reply) => {
    const refresh = readRefresh((req.params as { id: Id }).id);
    return refresh ? reply.send(view(refresh)) : fail(reply, 'Refresh not found.', 404);
  });

  app.post('/api/refreshes/:id/cancel', async (req, reply) => {
    const refresh = readRefresh((req.params as { id: Id }).id);
    if (!refresh) return fail(reply, 'Refresh not found.', 404);
    cancelRefresh(refresh);
    return reply.code(202).send({ ok: true });
  });

  app.post('/api/refreshes/:id/go-on', async (req, reply) => {
    const refresh = readRefresh((req.params as { id: Id }).id);
    if (!refresh) return fail(reply, 'Refresh not found.', 404);
    const body = z.object({ walk: z.enum(['again', 'incomplete']).optional() }).safeParse(req.body ?? {});
    if (!body.success) return fail(reply, body.error.issues[0]!.message);
    const why = goOn(refresh, body.data);
    return why ? fail(reply, why, 409) : reply.code(202).send({ ok: true });
  });

  /** What a collection is the refresh of, what was made as its refresh, and the refreshes of it. */
  app.get('/api/collections/:id/line', async (req, reply) => {
    const { id } = req.params as { id: Id };
    if (db.collectionStatus(id) === null) return fail(reply, 'Collection not found.', 404);
    const line: CollectionLine = {
      of: refreshOf('collection', id),
      next: refreshesMadeOf('collection', id),
      refreshes: refreshIdsOf(id).flatMap((refreshId) => {
        const refresh = readRefresh(refreshId);
        return refresh ? [{ id: refresh.id, state: stateOf(refresh), createdAt: refresh.createdAt }] : [];
      }),
    };
    return reply.send(line);
  });
}
