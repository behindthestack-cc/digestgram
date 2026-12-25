// The routes of the scope check (#145).

import type { FastifyInstance, FastifyReply } from 'fastify';
import { getConfig } from '../config.js';
import * as db from '../db.js';
import type { CheckSwitch } from '../../shared/linkedCheck.js';
import { askedPosts, checkRecord, type CheckRecord } from '../db/scopeChecks.js';
import type { Price } from '../selections/estimate.js';
import { checkOfAnalysis, checkOfDigest } from '../scopeCheck/linked.js';
import { scopePrices } from '../scopeCheck/prices.js';
import { startByItself } from '../scopeCheck/auto.js';
import { appScopeSettings, saveAppScopeSettings, switchedOff } from '../scopeCheck/switches.js';
import { warm } from '../scopeCheck/facts.js';
import { costOfLarger, estimateScopeCheck, findCheck, startScopeCheck, unfit, type Refusal } from '../scopeCheck/job.js';
import { countsOf, scopeView } from '../scopeCheck/view.js';
import { largerSample } from '../scopeCheck/larger.js';
import { readingPosts } from '../scopeCheck/reading.js';
import { scopeValues } from '../scopeCheck/values.js';
import { parseCheck } from '../scopeCheck/request.js';
import { isMatch, MATCHES_FROM, SCOPE_PAGE_SIZE, type ScopeCheckView, type ScopeGroup } from '../../shared/scopeCheck.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

const refused = (reply: FastifyReply, r: Refusal) => fail(reply, r.error, r.status);

/** A finished check never changes, and simulating its larger sample takes a moment: worked out once. */
const offers = new Map<string, ReturnType<typeof largerSample>>();

function offerFor(check: CheckRecord, price: Price | null): ReturnType<typeof largerSample> {
  const { reader, limitUsd } = scopeValues(db.selectionRecord(check.selectionId)!.projectId);
  const budget = readingPosts(check, price, reader, limitUsd);
  const key = `${check.id}:${budget}`;
  if (!offers.has(key)) offers.set(key, largerSample(countsOf(check), check.limits, budget));
  return offers.get(key)!;
}

/** With the larger sample that would probably decide it, when it is done and undecided. */
async function withLarger(view: Omit<ScopeCheckView, 'larger'>): Promise<ScopeCheckView> {
  // A check of criteria has every post already.
  if (view.status !== 'done' || view.about === 'criteria' || view.measurement.results.length === 1) return { ...view, larger: null };
  const check = checkRecord(view.id)!;
  const all = await scopePrices(view.selectionId);
  const offer = offerFor(check, all[2]);
  // Nothing larger is there when every post was asked already.
  if (!offer || (offer.selected <= check.selectedSize && offer.leftOut <= check.leftOutSize)) return { ...view, larger: null };
  return { ...view, larger: { ...offer, costUsd: costOfLarger(check, offer, ...all) } };
}

export function registerScopeChecks(app: FastifyInstance): void {
  app.get('/api/scope-check/settings', async (_req, reply) => reply.send(appScopeSettings()));

  app.post('/api/scope-check/settings', async (req, reply) => {
    const automatic = (req.body as { automatic?: unknown } | null)?.automatic;
    if (automatic !== null && typeof automatic !== 'boolean') return fail(reply, 'Say whether the check starts by itself.');
    return reply.send(saveAppScopeSettings(automatic));
  });

  app.get('/api/selections/:id/scope-check-switch', async (req, reply) => {
    const { id } = req.params as { id: Id };
    const selection = db.selectionRecord(id);
    const project = selection && db.getProject(selection.projectId);
    if (!project) return fail(reply, 'Selection not found.', 404);
    const made = unfit(id);
    return reply.send({ automatic: switchedOff(project) === null, jevOff: !getConfig().jev.enabled, skipped: made?.error ?? null, limitUsd: scopeValues(selection.projectId).limitUsd } satisfies CheckSwitch);
  });

  app.post('/api/selections/:id/scope-checks', async (req, reply) => {
    const parsed = parseCheck(req.body);
    if (!parsed.ok) return fail(reply, parsed.error);
    await warm((req.params as { id: Id }).id);
    const started = startScopeCheck((req.params as { id: Id }).id, parsed.request, ...(await scopePrices((req.params as { id: Id }).id)));
    if (!started.ok) return refused(reply, started);
    return reply.code(started.existing ? 200 : 202).send({ runId: started.runId, checkId: started.checkId });
  });

  app.post('/api/selections/:id/scope-checks/auto', async (req, reply) => {
    const parsed = parseCheck(req.body);
    if (!parsed.ok) return fail(reply, parsed.error);
    await warm((req.params as { id: Id }).id);
    const made = startByItself((req.params as { id: Id }).id, parsed.request, await scopePrices((req.params as { id: Id }).id));
    return made.ok ? reply.send(made.auto) : refused(reply, made);
  });

  app.post('/api/selections/:id/scope-checks/estimate', async (req, reply) => {
    const parsed = parseCheck(req.body);
    if (!parsed.ok) return fail(reply, parsed.error);
    await warm((req.params as { id: Id }).id);
    const made = estimateScopeCheck((req.params as { id: Id }).id, parsed.request, ...(await scopePrices((req.params as { id: Id }).id)));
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

  app.get('/api/analyses/:id/scope-check', async (req, reply) => reply.send(checkOfAnalysis((req.params as { id: Id }).id)));
  app.get('/api/digests/:id/scope-check', async (req, reply) => reply.send(checkOfDigest((req.params as { id: Id }).id)));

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
    const match = (['yes', 'no', 'none', 'differ'] as const).find((m) => m === q.match);
    const page = Math.max(1, Math.floor(Number(q.page ?? 1)) || 1);
    const found = askedPosts(id, { group, match }, MATCHES_FROM, SCOPE_PAGE_SIZE, (page - 1) * SCOPE_PAGE_SIZE);
    return reply.send({
      total: found.total,
      posts: found.posts.map(({ stratum, failure: _, ...p }) => ({ ...p, group: stratum, matches: p.reader ?? (p.probability === null ? null : isMatch(p.probability)) })),
    });
  });
}
