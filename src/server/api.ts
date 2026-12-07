import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import { globalEffort, plannerEffort, readGlobalSettings, writeGlobalSettings } from './appSettings.js';
import { getConfig, publicConfig } from './config.js';
import * as db from './db.js';
import { replay, subscribe } from './events.js';
import { listModels, verifyKey } from './llm.js';
import { InterviewRequestError, runInterviewRound, EditedSummarySchema } from './interview.js';
import { buildBrief, generateQuestionnaire, lookupBubble, suggestSeeds } from './planner.js';
import { SampleFailed, writeSample } from './sample.js';
import { cancelRun, startRun } from './pipeline/run.js';
import { createProjectFrom, patchProject } from './projects.js';
import { getSecret, maskSecret, openRouterKey, setSecret, telegramCredentials } from './secrets.js';
import * as tg from './telegram.js';
import { errorMessage } from './util.js';
import { appVersion } from './version.js';
import { QUESTION_TARGETS, type Id, type SetupStatus } from '../shared/types.js';

function fail(reply: FastifyReply, err: unknown, status = 400) {
  const message = errorMessage(err);
  return reply.code(status).send({ error: message });
}

async function status(): Promise<SetupStatus> {
  const cfg = getConfig();
  const tgStatus = await tg.status();
  const credsSource = getSecret('telegram.apiId').source;
  const keySource = getSecret('llm.apiKey').source;
  return {
    telegram: {
      hasCredentials: tgStatus.hasCredentials,
      credentialsSource: tgStatus.hasCredentials ? credsSource : null,
      authorized: tgStatus.authorized,
      phone: getSecret('telegram.phone').value,
      user: tgStatus.user,
      pendingAuth: tgStatus.pendingAuth,
    },
    openrouter: {
      hasKey: Boolean(openRouterKey()),
      keySource: openRouterKey() ? keySource ?? 'env' : null,
      models: {
        planner: cfg.llm.plannerModel,
        filter: cfg.llm.filterModel,
        writer: cfg.llm.writerModel,
        jev: cfg.jev.model,
      },
    },
    ready: tgStatus.authorized && Boolean(openRouterKey()),
    config: {
      ...publicConfig(cfg),
      // The effective values, including whatever the settings page stored.
      llm: { ...publicConfig(cfg).llm, reasoningEffort: globalEffort(), plannerReasoningEffort: plannerEffort() },
    },
  };
}

export function buildApp(): FastifyInstance {
  const app = Fastify({ logger: false, bodyLimit: 2 * 1024 * 1024 });

  // A bodyless POST is legitimate here ("start run", "cancel", "verify", "logout"). Fastify's
  // default JSON parser rejects an empty body with a 400, so treat it as an empty object.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    const text = (body as string).trim();
    if (text === '') return done(null, {});
    try {
      done(null, JSON.parse(text));
    } catch {
      const err = new Error('Body is not valid JSON.') as Error & { statusCode?: number };
      err.statusCode = 400;
      done(err, undefined);
    }
  });

  // ---------------------------------------------------------------- status & setup
  app.get('/api/status', async (_req, reply) => reply.send(await status()));
  app.get('/api/version', async (_req, reply) => reply.send({ version: appVersion() }));

  app.post('/api/setup/telegram/credentials', async (req, reply) => {
    const schema = z.object({
      apiId: z.string().trim().regex(/^\d{3,12}$/, 'api_id is a number, e.g. 1234567'),
      apiHash: z.string().trim().regex(/^[a-f0-9]{32}$/i, 'api_hash is 32 hexadecimal characters'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return fail(reply, parsed.error.issues[0]?.message ?? 'Invalid input');
    setSecret('telegram.apiId', parsed.data.apiId);
    setSecret('telegram.apiHash', parsed.data.apiHash.toLowerCase());
    return reply.send(await status());
  });

  app.post('/api/setup/telegram/send-code', async (req, reply) => {
    const parsed = z.object({ phone: z.string().trim().min(5) }).safeParse(req.body);
    if (!parsed.success) return fail(reply, 'Enter a phone number in international format.');
    try {
      const res = await tg.sendCode(parsed.data.phone);
      return reply.send({ ok: true, isCodeViaApp: res.isCodeViaApp });
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.post('/api/setup/telegram/verify-code', async (req, reply) => {
    const parsed = z.object({ code: z.string().trim().min(4) }).safeParse(req.body);
    if (!parsed.success) return fail(reply, 'Enter the code Telegram sent you.');
    try {
      const res = await tg.verifyCode(parsed.data.code);
      return reply.send({ ok: true, ...res, status: await status() });
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.post('/api/setup/telegram/verify-password', async (req, reply) => {
    const parsed = z.object({ password: z.string().min(1) }).safeParse(req.body);
    if (!parsed.success) return fail(reply, 'Enter your two-step verification password.');
    try {
      await tg.verifyPassword(parsed.data.password);
      return reply.send({ ok: true, status: await status() });
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.post('/api/setup/telegram/logout', async (_req, reply) => {
    await tg.logout();
    return reply.send(await status());
  });

  app.post('/api/setup/openrouter', async (req, reply) => {
    const parsed = z
      .object({ apiKey: z.string().trim().min(10, 'That does not look like an OpenRouter key.') })
      .safeParse(req.body);
    if (!parsed.success) return fail(reply, parsed.error.issues[0]?.message ?? 'Invalid key');
    setSecret('llm.apiKey', parsed.data.apiKey);
    try {
      const verification = await verifyKey();
      const usable = verification.chat.ok || verification.decisions.ok;
      if (!usable) {
        // Do not keep a key that neither surface accepts.
        setSecret('llm.apiKey', null);
        return reply.send({
          ok: false,
          error:
            verification.chat.error ??
            verification.decisions.error ??
            'OpenRouter rejected this key.',
          verification,
          status: await status(),
        });
      }
      return reply.send({ ok: true, verification, status: await status() });
    } catch (err) {
      setSecret('llm.apiKey', null);
      return reply.send({ ok: false, error: errorMessage(err), status: await status() });
    }
  });

  app.post('/api/setup/openrouter/clear', async (_req, reply) => {
    setSecret('llm.apiKey', null);
    return reply.send(await status());
  });

  app.post('/api/setup/verify', async (_req, reply) => {
    try {
      return reply.send(await verifyKey());
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.get('/api/models', async (_req, reply) => {
    try {
      const models = await listModels();
      return reply.send(models);
    } catch (err) {
      return fail(reply, err);
    }
  });

  // ---------------------------------------------------------------- global settings
  app.get('/api/settings', async (_req, reply) => reply.send(readGlobalSettings()));

  app.post('/api/settings', async (req, reply) => {
    const effort = z.enum(['minimal', 'low', 'medium', 'high', 'none']);
    const parsed = z
      .object({ reasoningEffort: effort.nullable().optional(), plannerReasoningEffort: effort.nullable().optional() })
      .safeParse(req.body);
    if (!parsed.success) return fail(reply, parsed.error.issues[0]?.message ?? 'Invalid settings.');
    return reply.send(writeGlobalSettings(parsed.data));
  });

  // ---------------------------------------------------------------- telegram search
  app.get('/api/telegram/search', async (req, reply) => {
    const query = (req.query as { q?: string }).q ?? '';
    const limit = Number((req.query as { limit?: string }).limit ?? 20);
    try {
      const results = await tg.searchChannels(query, Number.isFinite(limit) ? limit : 20);
      return reply.send({ results: results.map(tg.toCandidate) });
    } catch (err) {
      return fail(reply, err);
    }
  });

  // ---------------------------------------------------------------- planner
  app.post('/api/planner/questionnaire', async (req, reply) => {
    const parsed = z.object({ description: z.string().trim().min(10) }).safeParse(req.body);
    if (!parsed.success) return fail(reply, 'Describe the bubble in at least a sentence.');
    try {
      return reply.send(await generateQuestionnaire(parsed.data.description));
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.post('/api/planner/brief', async (req, reply) => {
    const parsed = z
      .object({
        description: z.string().default(''),
        answers: z
          .array(z.object({ question: z.string(), answer: z.string().default('') }))
          .default([]),
        keywords: z.array(z.string()).default([]),
      })
      .safeParse(req.body);
    if (!parsed.success) return fail(reply, 'Invalid brief input.');
    try {
      return reply.send(await buildBrief(parsed.data));
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.post('/api/planner/lookup', async (req, reply) => {
    const parsed = z.object({ description: z.string().trim().min(10) }).safeParse(req.body);
    if (!parsed.success) return fail(reply, 'Describe the bubble in at least a sentence.');
    try {
      return reply.send(await lookupBubble(parsed.data.description));
    } catch (err) {
      return fail(reply, err);
    }
  });

  const RoundBody = z.object({
    description: z.string().trim().min(10),
    lookup: z.object({
      keywords: z.array(z.string()).default([]),
      factSheet: z.string().default(''),
      sources: z.array(z.object({ url: z.string(), title: z.string(), content: z.string() })).default([]),
      channels: z
        .array(
          z.object({
            tgId: z.string(),
            username: z.string().nullable(),
            title: z.string(),
            participants: z.number().nullable(),
            verified: z.boolean().default(false),
            about: z.string().nullable().optional(),
            excerpts: z.array(z.string()).default([]),
          }),
        )
        .default([]),
      searchCount: z.number().default(0),
      costUsd: z.number().default(0),
      warnings: z.array(z.string()).default([]),
      model: z.string().nullable().default(null),
    }),
    rounds: z
      .array(
        z.object({
          questions: z.array(
            z.object({
              id: z.string(),
              question: z.string(),
              why: z.string().optional(),
              kind: z.enum(['text', 'choice', 'multi']),
              options: z.array(z.string()).optional(),
              placeholder: z.string().optional(),
              recommended: z.string().default(''),
              target: z.enum(QUESTION_TARGETS),
            }),
          ),
          answers: z.array(
            z.object({
              questionId: z.string(),
              question: z.string(),
              answer: z.string(),
              round: z.number().optional(),
              how: z.enum(['recommended', 'own', 'doesnt_matter']).optional(),
              target: z.enum(QUESTION_TARGETS).optional(),
            }),
          ),
          note: z.string().default(''),
          correction: z.string().optional(),
        }),
      )
      .max(8),
    action: z.enum(['next', 'good_enough', 'correct']),
    correction: z.string().optional(),
    summary: EditedSummarySchema.optional(),
  });

  app.post('/api/planner/round', async (req, reply) => {
    const parsed = RoundBody.safeParse(req.body);
    if (!parsed.success) return fail(reply, 'Invalid interview request.');
    try {
      return reply.send(await runInterviewRound(parsed.data));
    } catch (err) {
      return fail(reply, err, err instanceof InterviewRequestError ? 400 : 502);
    }
  });

  app.post('/api/planner/seeds', async (req, reply) => {
    const parsed = z
      .object({
        description: z.string().default(''),
        topicStatement: z.string().default(''),
        coverage: z.array(z.string()).optional(),
        channels: z
          .array(
            z.object({
              tgId: z.string(),
              username: z.string().nullable(),
              title: z.string(),
              participants: z.number().nullable(),
              verified: z.boolean().default(false),
              about: z.string().nullable().optional(),
            }),
          )
          .optional(),
        keywords: z.array(z.string()).default([]),
        limit: z.number().int().min(1).max(40).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return fail(reply, 'Invalid seed request.');
    try {
      return reply.send(await suggestSeeds(parsed.data));
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.post('/api/planner/sample', async (req, reply) => {
    const parsed = z
      .object({
        brief: z.object({
          description: z.string().default(''),
          topicStatement: z.string().default(''),
          coverage: z.array(z.string()).optional(),
          sections: z.array(z.string()).optional(),
          filterRules: z.array(z.string()).optional(),
          exclusions: z.array(z.string()).optional(),
          sourceNote: z.string().optional(),
        }),
        seeds: z
          .array(z.object({ tgId: z.string(), username: z.string().nullable(), title: z.string(), participants: z.number().nullable() }))
          .min(1),
        language: z.string().default('auto'),
        reasoningEffort: z.enum(['minimal', 'low', 'medium', 'high']).nullable().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return fail(reply, 'Invalid sample request.');
    try {
      return reply.send(await writeSample({ ...parsed.data, brief: { answers: [], keywords: [], ...parsed.data.brief } }));
    } catch (err) {
      if (err instanceof SampleFailed) return reply.code(502).send({ error: err.message, costUsd: err.costUsd });
      return fail(reply, err, 502);
    }
  });

  // ---------------------------------------------------------------- projects
  app.get('/api/projects', async (_req, reply) => reply.send({ projects: db.listProjects() }));

  app.post('/api/projects', async (req, reply) => {
    const result = createProjectFrom(req.body);
    if (!result.ok) return fail(reply, result.error);
    return reply.code(201).send({ project: result.project });
  });

  app.get('/api/projects/:id', async (req, reply) => {
    const project = db.getProject((req.params as { id: Id }).id);
    if (!project) return fail(reply, 'Project not found.', 404);
    return reply.send({
      project,
      runs: db.listRuns(project.id),
      digests: db.listDigests(project.id),
    });
  });

  app.patch('/api/projects/:id', async (req, reply) => {
    const result = patchProject((req.params as { id: Id }).id, req.body);
    if (result.ok) return reply.send({ project: result.project });
    if ('notFound' in result) return fail(reply, 'Project not found.', 404);
    return fail(reply, result.error);
  });

  app.delete('/api/projects/:id', async (req, reply) => {
    db.deleteProject((req.params as { id: Id }).id);
    return reply.send({ ok: true });
  });

  // ---------------------------------------------------------------- runs
  app.post('/api/projects/:id/runs', async (req, reply) => {
    try {
      const body = req.body as { lookbackHours?: unknown } | null | undefined;
      const res = await startRun((req.params as { id: Id }).id, { lookbackHours: body?.lookbackHours });
      return reply.code(202).send(res);
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.get('/api/runs', async (req, reply) => {
    const projectId = (req.query as { projectId?: string }).projectId;
    return reply.send({ runs: db.listRuns(projectId) });
  });

  app.get('/api/runs/:id', async (req, reply) => {
    const run = db.getRun((req.params as { id: Id }).id);
    if (!run) return fail(reply, 'Run not found.', 404);
    return reply.send({
      run,
      channels: db.listChannels(run.id),
      edges: db.listEdges(run.id),
    });
  });

  app.get('/api/runs/:id/channels', async (req, reply) => {
    const id = (req.params as { id: Id }).id;
    return reply.send({ channels: db.listChannels(id), edges: db.listEdges(id) });
  });

  app.get('/api/runs/:id/posts', async (req, reply) => {
    const id = (req.params as { id: Id }).id;
    const q = req.query as { stage?: string; channel?: string; limit?: string };
    const stage = (['all', 'prefilter', 'jev', 'llm'].includes(q.stage ?? '') ? q.stage : 'all') as
      | 'all'
      | 'prefilter'
      | 'jev'
      | 'llm';
    return reply.send({
      posts: db.listPosts(id, { stage, channelTgId: q.channel, limit: Number(q.limit ?? 300) }),
    });
  });

  app.post('/api/runs/:id/cancel', async (req, reply) => {
    const id = (req.params as { id: Id }).id;
    const run = db.getRun(id);
    if (!run) return fail(reply, 'Run not found.', 404);
    if (run.status !== 'running') return fail(reply, 'This run is no longer running.');
    cancelRun(id);
    return reply.send({ ok: true });
  });

  app.get('/api/runs/:id/events', (req: FastifyRequest, reply: FastifyReply) => {
    const id = (req.params as { id: Id }).id;
    const after = Number((req.query as { after?: string }).after ?? 0);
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
    req.raw.on('close', () => {
      clearInterval(ping);
      unsubscribe();
    });
  });

  // ---------------------------------------------------------------- digests
  app.get('/api/digests', async (req, reply) => {
    const projectId = (req.query as { projectId?: string }).projectId;
    return reply.send({ digests: db.listDigests(projectId) });
  });

  app.get('/api/digests/:id', async (req, reply) => {
    const digest = db.getDigest((req.params as { id: Id }).id);
    if (!digest) return fail(reply, 'Digest not found.', 404);
    return reply.send({ digest });
  });

  app.get('/api/digests/:id/html', async (req, reply) => {
    const digest = db.getDigest((req.params as { id: Id }).id);
    if (!digest) return fail(reply, 'Digest not found.', 404);
    return reply.type('text/html; charset=utf-8').send(digest.html);
  });

  app.delete('/api/digests/:id', async (req, reply) => {
    db.deleteDigest((req.params as { id: Id }).id);
    return reply.send({ ok: true });
  });

  // ---------------------------------------------------------------- misc
  app.get('/api/secrets/mask', async (_req, reply) => {
    return reply.send({
      telegramApiId: maskSecret(getSecret('telegram.apiId').value),
      telegramApiHash: maskSecret(getSecret('telegram.apiHash').value),
      openrouter: maskSecret(openRouterKey()),
      credentials: telegramCredentials() ? 'configured' : 'missing',
    });
  });

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    // Respect the status the error carries (400 for a bad body, 413 for too large, …) and
    // only treat genuinely unexpected failures as 500s.
    const status = typeof err.statusCode === 'number' && err.statusCode >= 400 ? err.statusCode : 500;
    if (status >= 500) console.error('[api]', err);
    reply.code(status).send({ error: errorMessage(err) });
  });

  return app;
}
