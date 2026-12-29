// The settings of the chat models: the switch between OpenRouter and the Claude subscription.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { chooseClaudeModel, chosenClaudeModel, claudeSwitchedOn, setUsageStop, switchChatModels } from '../appSettings.js';
import { fail } from '../http/fail.js';
import type { ChatModels, ClaudeModels } from '../../shared/types.js';
import { claudeRefusedWords, modelRefusedWords } from '../../shared/claudeWords.js';
import { bareClaudeModel, CHOSEN_ROLES, CLAUDE_MODELS, claudeName, isExactModel, NOT_EXACT, ROLE_NAMES } from '../../shared/subscription.js';
import { usageStopView } from '../models/usageStop.js';
import { testClaudeCode, tinyRequest } from './setup.js';

const current = (): ChatModels => ({ source: claudeSwitchedOn() ? 'claude' : 'openrouter' });

const PERCENT = 'The percentage is a whole number from 1 to 100.';
const usageBody = z.object({ on: z.boolean().optional(), percent: z.number().int().min(1).max(100).optional() });

const claudeModelsView = (): ClaudeModels => ({
  on: claudeSwitchedOn(),
  roles: Object.fromEntries(
    CHOSEN_ROLES.map((role) => {
      const usual = bareClaudeModel(CLAUDE_MODELS[role]);
      return [role, { model: chosenClaudeModel(role) ?? usual, usual }];
    }),
  ) as ClaudeModels['roles'],
});

const roleBody = z.object({ role: z.enum(CHOSEN_ROLES), model: z.string().trim().nullable() });

/** Takes a chosen model once its tiny request is answered; the default needs none. */
function registerClaudeModels(app: FastifyInstance): void {
  app.get('/api/settings/claude-models', async (_req, reply) => reply.send(claudeModelsView()));

  app.post('/api/settings/claude-models', async (req, reply) => {
    const parsed = roleBody.safeParse(req.body);
    if (!parsed.success) return fail(reply, 'Choose a role and a Claude model.');
    const { role, model } = parsed.data;
    if (model !== null && !isExactModel(model)) return fail(reply, NOT_EXACT);
    if (model !== null) {
      const tried = await tinyRequest(model);
      const kept = claudeName(claudeModelsView().roles[role].model);
      if (!tried.ok) return fail(reply, modelRefusedWords(model, tried.failure, ROLE_NAMES[role], kept));
    }
    chooseClaudeModel(role, model === bareClaudeModel(CLAUDE_MODELS[role]) ? null : model);
    return reply.send(claudeModelsView());
  });
}

/** Routes of their own: the answers of /api/settings are recorded. */
export function registerChatModels(app: FastifyInstance): void {
  registerClaudeModels(app);
  app.get('/api/settings/usage-stop', async (_req, reply) => reply.send(usageStopView()));

  app.post('/api/settings/usage-stop', async (req, reply) => {
    const parsed = usageBody.safeParse(req.body);
    if (!parsed.success) return fail(reply, PERCENT);
    setUsageStop(parsed.data);
    return reply.send(usageStopView());
  });

  app.get('/api/settings/chat-models', async (_req, reply) => reply.send(current()));

  app.post('/api/settings/chat-models', async (req, reply) => {
    const parsed = z.object({ source: z.enum(['openrouter', 'claude']) }).safeParse(req.body);
    if (!parsed.success) return fail(reply, 'Choose OpenRouter or the Claude subscription.');
    const toClaude = parsed.data.source === 'claude';
    if (toClaude) {
      const found = await testClaudeCode();
      if (found.state !== 'working') return fail(reply, claudeRefusedWords(found));
    }
    switchChatModels(toClaude);
    return reply.send(current());
  });
}
