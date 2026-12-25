// The route by which a person says whether a left-out post matters (#167). It asks no model: the
// result is worked out again from what is stored.

import type { FastifyInstance } from 'fastify';
import { checkRecord } from '../db/scopeChecks.js';
import { keepNote } from '../db/runChecks.js';
import { saveJudged } from '../db/scopeJudged.js';
import { noteOf } from '../scopeCheck/linked.js';
import { forgetView, scopeView } from '../scopeCheck/view.js';
import type { Id } from '../../shared/types.js';
import type { ScopeCheckView } from '../../shared/scopeCheck.js';
import { fail } from './shared.js';

const GONE = 'This check isn’t kept any more.';
const NOT_LISTED = 'This post isn’t one of the left-out posts to judge.';

interface Offers {
  forget(checkId: Id): void;
  withLarger(view: Omit<ScopeCheckView, 'larger'>): Promise<ScopeCheckView>;
}

export function registerScopeJudged(app: FastifyInstance, { forget, withLarger }: Offers): void {
  app.post('/api/scope-checks/:id/posts/:postId/answer', async (req, reply) => {
    const { id, postId } = req.params as { id: Id; postId: string };
    const { matters } = (req.body ?? {}) as { matters?: unknown };
    if (matters !== null && typeof matters !== 'boolean') return fail(reply, 'Say whether the post matters.');
    if (!checkRecord(id)) return fail(reply, GONE, 404);
    if (!scopeView(id)?.toJudge?.some((p) => p.postId === Number(postId))) return fail(reply, NOT_LISTED);
    for (const changed of saveJudged(id, Number(postId), matters)) {
      forgetView(changed);
      forget(changed);
      // As when a check ends after its digest: the note of every question and digest that shows it is written anew.
      const note = noteOf(changed);
      if (note && note.status !== 'running') keepNote(changed, note);
    }
    return reply.send({ check: await withLarger(scopeView(id)!) });
  });
}
