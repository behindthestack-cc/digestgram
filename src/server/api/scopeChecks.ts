// The routes of the scope check (#145).

import type { FastifyInstance, FastifyReply } from 'fastify';
import { getConfig } from '../config.js';
import * as db from '../db.js';
import type { CheckSwitch } from '../../shared/linkedCheck.js';
import { askedPosts, checkRecord, type CheckRecord } from '../db/scopeChecks.js';
import type { Price } from '../selections/estimate.js';
import { checkOfAnalysis, checkOfDigest } from '../scopeCheck/linked.js';
import { offerOfDigest, startForDigest } from '../scopeCheck/ofCriteria.js';
import { scopePrices } from '../scopeCheck/prices.js';
import { startByItself } from '../scopeCheck/auto.js';
import { appScopeSettings, saveAppScopeSettings, switchedOff } from '../scopeCheck/switches.js';
import { warm } from '../scopeCheck/facts.js';
import { costOfLarger, estimateScopeCheck, findCheck, startScopeCheck, unfit, type Refusal } from '../scopeCheck/job.js';
import { countsOf, scopeView } from '../scopeCheck/view.js';
import { largerSample } from '../scopeCheck/larger.js';
import { staysOpen } from '../scopeCheck/settle.js';
import { readingPosts } from '../scopeCheck/reading.js';
import { scopeValues } from '../scopeCheck/values.js';
import { parseCheck } from '../scopeCheck/request.js';
import { isMatch, MATCHES_FROM, SCOPE_PAGE_SIZE, type ScopeCheckView, type ScopeGroup } from '../../shared/scopeCheck.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';
import { registerScopeJudged } from './scopeJudged.js';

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

/** A finished check never changes: worked out once, with the offer of its size. */
const open = new Map<string, boolean>();

/** Both rest on the counts of the check, which a person's answer changes (#167). */
const forgetOffers = (checkId: Id): void => {
  for (const kept of [offers, open]) for (const key of kept.keys()) if (key.startsWith(`${checkId}:`)) kept.delete(key);
};

/** With the larger sample that would probably decide it, when it is done and undecided, or that none would. */
async function withLarger(view: Omit<ScopeCheckView, 'larger'>): Promise<ScopeCheckView> {
  const { results, read = 0 } = view.measurement;
  if (view.status !== 'done' || results.length < 2) return { ...view, larger: null };
  // A check of criteria has every post already.
  if (view.about === 'criteria') return { ...view, larger: null, moreWontSettle: read > 0 };
  const check = checkRecord(view.id)!;
  const all = await scopePrices(view.selectionId);
  const offer = await offerFor(check, all[2]);
  // Nothing larger is there when every post was asked already.
  const larger = offer && (offer.selected > check.selectedSize || offer.leftOut > check.leftOutSize) ? offer : null;
  if (['fits', 'may_miss', 'other'].every((r) => results.includes(r as never))) {
    const size = larger ?? { selected: check.groups.selected, leftOut: check.groups.leftOut };
    const key = `${check.id}:${size.selected}:${size.leftOut}`;
    if (!open.has(key)) {
      const { selected, leftOut, known } = countsOf(check);
      open.set(key, staysOpen(selected, leftOut, check.limits, size, known));
    }
    if (open.get(key)) return { ...view, larger: null, moreWontSettle: true };
  }
  return { ...view, larger: larger && { ...larger, costUsd: costOfLarger(check, larger, ...all) } };
}

export function registerScopeChecks(app: FastifyInstance): void {
  registerScopeJudged(app, { forget: forgetOffers, withLarger });
  app.get('/api/scope-check/settings', async (_req, reply) => reply.send(appScopeSettings()));

  app.post('/api/scope-check/settings', async (req, reply) => {
    const body = (req.body ?? {}) as { automatic?: unknown; automaticDigest?: unknown };
    const said = [body.automatic, body.automaticDigest].filter((v) => v !== undefined);
    if (said.length === 0 || said.some((v) => v !== null && typeof v !== 'boolean')) return fail(reply, 'Say whether the check starts by itself.');
    return reply.send(saveAppScopeSettings(body as { automatic?: boolean | null; automaticDigest?: boolean | null }));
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
    const { id } = req.params as { id: Id };
    await warm(id);
    const started = startScopeCheck(id, parsed.request, ...(await scopePrices(id)));
    if (!started.ok) return refused(reply, started);
    return reply.code(started.existing ? 200 : 202).send({ runId: started.runId, checkId: started.checkId });
  });

  app.post('/api/selections/:id/scope-checks/auto', async (req, reply) => {
    const parsed = parseCheck(req.body);
    if (!parsed.ok) return fail(reply, parsed.error);
    const { id } = req.params as { id: Id };
    await warm(id);
    const made = startByItself(id, parsed.request, await scopePrices(id));
    return made.ok ? reply.send(made.auto) : refused(reply, made);
  });

  app.post('/api/selections/:id/scope-checks/estimate', async (req, reply) => {
    const parsed = parseCheck(req.body);
    if (!parsed.ok) return fail(reply, parsed.error);
    const { id } = req.params as { id: Id };
    await warm(id);
    const made = estimateScopeCheck(id, parsed.request, ...(await scopePrices(id)));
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
  app.get('/api/digests/:id/scope-check', async (req, reply) => {
    const { id } = req.params as { id: Id };
    const offer = offerOfDigest(id);
    return reply.send({ ...checkOfDigest(id), ...(offer ? { offer } : {}) });
  });
  app.post('/api/digests/:id/scope-check', async (req, reply) => {
    const started = await startForDigest((req.params as { id: Id }).id);
    return started.ok ? reply.code(202).send({ checkId: started.checkId }) : refused(reply, started);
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
    const match = (['yes', 'no', 'none', 'differ'] as const).find((m) => m === q.match);
    const page = Math.max(1, Math.floor(Number(q.page ?? 1)) || 1);
    const found = askedPosts(id, { group, match }, MATCHES_FROM, SCOPE_PAGE_SIZE, (page - 1) * SCOPE_PAGE_SIZE);
    return reply.send({
      total: found.total,
      posts: found.posts.map(({ stratum, failure: _, ...p }) => ({ ...p, group: stratum, matches: p.judged ?? p.reader ?? (p.probability === null ? null : isMatch(p.probability)) })),
    });
  });
}
