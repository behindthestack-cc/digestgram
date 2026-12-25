// The routes of the scope check (#145).

import type { FastifyInstance, FastifyReply } from 'fastify';
import { getConfig } from '../config.js';
import { askedPosts, checkRecord } from '../db/scopeChecks.js';
import { jevPrice, priceOf } from '../selections/estimate.js';
import { defaultReader } from '../questions/snapshotFor.js';
import { startByItself } from '../scopeCheck/auto.js';
import { appScopeSettings, saveAppScopeSettings } from '../scopeCheck/switches.js';
import { costOfLarger, estimateScopeCheck, findCheck, startScopeCheck, type Refusal } from '../scopeCheck/job.js';
import { countsOf, scopeView } from '../scopeCheck/view.js';
import { largerSample } from '../scopeCheck/estimate.js';
import { parseCheck } from '../scopeCheck/request.js';
import { isMatch, MATCHES_FROM, SCOPE_PAGE_SIZE, type ScopeCheckView, type ScopeGroup } from '../../shared/scopeCheck.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

const price = () => jevPrice(getConfig().jev.model);
/** Both prices a start needs: Jev's, and that of the model that suggests the search words. */
const prices = () => Promise.all([price(), priceOf(defaultReader(), 'chat')]);
const refused = (reply: FastifyReply, r: Refusal) => fail(reply, r.error, r.status);

/** With the larger sample that would probably decide it, when it is done and undecided. */
async function withLarger(view: Omit<ScopeCheckView, 'larger'>): Promise<ScopeCheckView> {
  if (view.status !== 'done' || view.measurement.results.length === 1) return { ...view, larger: null };
  const check = checkRecord(view.id)!;
  const offer = largerSample(countsOf(check), check.limits);
  // Nothing larger is there when every post was asked already.
  if (!offer || (offer.selected <= check.selectedSize && offer.leftOut <= check.leftOutSize)) return { ...view, larger: null };
  return { ...view, larger: { ...offer, costUsd: costOfLarger(check, offer, ...(await prices())) } };
}

export function registerScopeChecks(app: FastifyInstance): void {
  app.get('/api/scope-check/settings', async (_req, reply) => reply.send(appScopeSettings()));

  app.post('/api/scope-check/settings', async (req, reply) => {
    const automatic = (req.body as { automatic?: unknown } | null)?.automatic;
    if (automatic !== null && typeof automatic !== 'boolean') return fail(reply, 'Say whether the check starts by itself.');
    return reply.send(saveAppScopeSettings(automatic));
  });

  app.post('/api/selections/:id/scope-checks', async (req, reply) => {
    const parsed = parseCheck(req.body);
    if (!parsed.ok) return fail(reply, parsed.error);
    const started = startScopeCheck((req.params as { id: Id }).id, parsed.request, ...(await prices()));
    if (!started.ok) return refused(reply, started);
    return reply.code(started.existing ? 200 : 202).send({ runId: started.runId, checkId: started.checkId });
  });

  app.post('/api/selections/:id/scope-checks/auto', async (req, reply) => {
    const parsed = parseCheck(req.body);
    if (!parsed.ok) return fail(reply, parsed.error);
    const made = startByItself((req.params as { id: Id }).id, parsed.request, await prices());
    return made.ok ? reply.send(made.auto) : refused(reply, made);
  });

  app.post('/api/selections/:id/scope-checks/estimate', async (req, reply) => {
    const parsed = parseCheck(req.body);
    if (!parsed.ok) return fail(reply, parsed.error);
    const made = estimateScopeCheck((req.params as { id: Id }).id, parsed.request, ...(await prices()));
    if (!made.ok) return refused(reply, made);
    return reply.send({ estimate: made.estimate });
  });

  app.post('/api/selections/:id/scope-checks/find', async (req, reply) => {
    const parsed = parseCheck(req.body);
    if (!parsed.ok) return fail(reply, parsed.error);
    const found = findCheck((req.params as { id: Id }).id, parsed.request);
    if (!found.ok) return refused(reply, found);
    const view = found.check && scopeView(found.check.id);
    return reply.send({ check: view ? await withLarger(view) : null, matches: found.matches });
  });

  app.get('/api/scope-checks/:id', async (req, reply) => {
    const view = scopeView((req.params as { id: Id }).id);
    if (!view) return fail(reply, 'This check isn’t kept any more.', 404);
    return reply.send({ check: await withLarger(view) });
  });

  app.get('/api/scope-checks/:id/posts', async (req, reply) => {
    const { id } = req.params as { id: Id };
    if (!checkRecord(id)) return fail(reply, 'This check isn’t kept any more.', 404);
    const q = req.query as { group?: string; match?: string; page?: string };
    const group = (['selected', 'left_out'] as ScopeGroup[]).find((g) => g === q.group);
    const match = (['yes', 'no', 'none'] as const).find((m) => m === q.match);
    const page = Math.max(1, Math.floor(Number(q.page ?? 1)) || 1);
    const found = askedPosts(id, { group, match }, MATCHES_FROM, SCOPE_PAGE_SIZE, (page - 1) * SCOPE_PAGE_SIZE);
    return reply.send({
      total: found.total,
      posts: found.posts.map(({ stratum, failure: _, ...p }) => ({ ...p, group: stratum, matches: p.probability === null ? null : isMatch(p.probability) })),
    });
  });
}
