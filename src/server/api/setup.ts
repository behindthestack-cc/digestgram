// Status, version, setup, models, settings, Telegram search and the secrets mask.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { globalEffort, plannerEffort, readerEffort, reconcilerEffort, readGlobalSettings, writeGlobalSettings } from '../appSettings.js';
import { getConfig, publicConfig } from '../config.js';
import { listModels, verifyKey } from '../llm.js';
import { askClaudeCode, claudeCodeInstall, type ClaudeFailure, type ClaudeReply } from '../models/claudeCode.js';
import { clearUsage, noteReply } from '../models/usageStop.js';
import { getSecret, maskSecret, openRouterKey, setSecret, telegramCredentials } from '../secrets.js';
import * as tg from '../telegram.js';
import { errorMessage } from '../util.js';
import { appVersion } from '../version.js';
import type { ClaudeCodeStatus, SetupStatus } from '../../shared/types.js';
import { fail } from '../http/fail.js';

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
      llm: { ...publicConfig(cfg).llm, reasoningEffort: globalEffort(), plannerReasoningEffort: plannerEffort(), readerReasoningEffort: readerEffort(), reconcilerReasoningEffort: reconcilerEffort() },
    },
  };
}

/** The failures that the Setup page tells apart; every other one is "did not answer". */
const NOT_ANSWERING: Partial<Record<ClaudeFailure, 'outdated' | 'refused' | 'paid-login'>> = {
  'unknown-option': 'outdated',
  refused: 'refused',
  'paid-login': 'paid-login',
};

/** What can be said of Claude Code without asking a model. */
async function claudeCode(): Promise<ClaudeCodeStatus> {
  const install = await claudeCodeInstall();
  if (install.found === 'logged-in') return { state: 'untested', plan: install.plan };
  if (install.found === 'logged-out') return { state: 'not-logged-in', plan: null };
  if (install.found === 'not-installed') return { state: 'not-installed', plan: null };
  return { state: 'not-answering', why: install.found === 'outdated' ? 'outdated' : 'no-reply', plan: null };
}

/** One tiny request to a Claude model, which the usage stop never holds back. */
export async function tinyRequest(model: string): Promise<ClaudeReply> {
  const reply = await askClaudeCode({ system: 'Answer with the one word ok.', prompt: 'ok?', model, timeoutMs: 60_000 });
  // One that isn't paid as extra usage says that the plan can be used again.
  if (reply.ok && !reply.allowance?.paidExtra) clearUsage();
  noteReply(reply);
  return reply;
}

/** Proves the connection with one tiny request, because Claude Code reports "logged in" for any token. */
export async function testClaudeCode(): Promise<ClaudeCodeStatus> {
  const before = await claudeCode();
  if (before.state !== 'untested') return before;
  const reply = await tinyRequest('claude-haiku-5-5');
  const { plan } = before;
  if (reply.ok) return { state: 'working', plan };
  if (reply.failure === 'not-installed') return { state: 'not-installed', plan };
  if (reply.failure === 'not-logged-in') return { state: 'not-logged-in', plan };
  if (reply.failure === 'usage-limit') return { state: 'not-answering', why: 'usage-limit', until: reply.limit?.resetsAt, plan };
  return { state: 'not-answering', why: NOT_ANSWERING[reply.failure] ?? 'no-reply', plan };
}

export function registerSetup(app: FastifyInstance): void {
  // A route of its own: the answers of /api/status are recorded, and it is polled.
  app.get('/api/setup/claude-code', async (_req, reply) => reply.send(await claudeCode()));
  app.post('/api/setup/claude-code/test', async (_req, reply) => reply.send(await testClaudeCode()));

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
      .object({
        reasoningEffort: effort.nullable().optional(),
        plannerReasoningEffort: effort.nullable().optional(),
        readerReasoningEffort: effort.nullable().optional(),
        reconcilerReasoningEffort: effort.nullable().optional(),
      })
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
}

export function registerSecretsMask(app: FastifyInstance): void {
  // ---------------------------------------------------------------- misc
  app.get('/api/secrets/mask', async (_req, reply) => {
    return reply.send({
      telegramApiId: maskSecret(getSecret('telegram.apiId').value),
      telegramApiHash: maskSecret(getSecret('telegram.apiHash').value),
      openrouter: maskSecret(openRouterKey()),
      credentials: telegramCredentials() ? 'configured' : 'missing',
    });
  });
}
