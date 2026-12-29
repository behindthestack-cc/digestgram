// The settings of the chat models: the switch between OpenRouter and the Claude subscription.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { claudeSwitchedOn, setUsageStop, switchChatModels } from '../appSettings.js';
import { fail } from '../http/fail.js';
import type { ChatModels } from '../../shared/types.js';
import { claudeRefusedWords } from '../../shared/claudeWords.js';
import { usageStopView } from '../models/usageStop.js';
import { testClaudeCode } from './setup.js';

const current = (): ChatModels => ({ source: claudeSwitchedOn() ? 'claude' : 'openrouter' });

const PERCENT = 'The percentage is a whole number from 1 to 100.';
const usageBody = z.object({ on: z.boolean().optional(), percent: z.number().int().min(1).max(100).optional() });

/** Routes of their own: the answers of /api/settings are recorded. */
export function registerChatModels(app: FastifyInstance): void {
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
