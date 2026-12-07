import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import './helpers/t0Oracle.js';

/**
 * The gateway oracle (spec #38, ticket #39): the exact bytes of the request bodies chat and
 * chatJson send, with no web search. Later tickets keep these byte-identical.
 */

const { chat } = await import('../src/server/llm.js');
const { chatJson } = await import('../src/server/structuredChat.js');
const { loadConfig } = await import('../src/server/config.js');
const { z } = await import('zod');

const sent: string[] = [];

beforeEach(() => {
  loadConfig();
  sent.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      sent.push(String(init.body));
      return new Response(
        JSON.stringify({
          choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '{"ok":true}' } }],
          usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.001 },
          model: 'oracle/model-a',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('chat sends this exact body', async () => {
  await chat({ model: 'oracle/model-a', system: 'You are an oracle.', user: 'Say hi.', temperature: 0.3, maxTokens: 500, reasoningEffort: 'low' });
  expect(sent).toHaveLength(1);
  await expect(sent[0] + '\n').toMatchFileSnapshot('./golden/t0/gateway-chat-body.json');
});

it('chat with only a user message and the config defaults sends this exact body', async () => {
  await chat({ model: 'oracle/model-a', user: 'Say hi.' });
  await expect(sent[0] + '\n').toMatchFileSnapshot('./golden/t0/gateway-chat-minimal-body.json');
});

it('chatJson sends this exact body', async () => {
  await chatJson(
    { model: 'oracle/model-a', system: 'You are an oracle.', user: 'Answer in JSON.', temperature: 0.1, maxTokens: 800, reasoningEffort: 'medium' },
    z.object({ ok: z.boolean() }),
  );
  expect(sent).toHaveLength(1);
  await expect(sent[0] + '\n').toMatchFileSnapshot('./golden/t0/gateway-chatjson-body.json');
});
