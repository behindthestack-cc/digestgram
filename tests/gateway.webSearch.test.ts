import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import './helpers/realProjectsOracle.js';

/** Web search on chat calls (spec #38, ticket #41): the request body and the returned citations. */

const { chat } = await import('../src/server/llm.js');
const { chatJson } = await import('../src/server/structuredChat.js');
const { loadConfig } = await import('../src/server/config.js');
const { z } = await import('zod');

const sent: any[] = [];

beforeEach(() => {
  loadConfig();
  sent.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: 'stop',
              message: {
                role: 'assistant',
                content: '{"ok":true}',
                annotations: [
                  { type: 'url_citation', url_citation: { url: 'https://a.example/x', title: 'A', content: 'About A', start_index: 0, end_index: 4 } },
                  { type: 'file_citation', file_citation: { id: 'ignored' } },
                  { type: 'url_citation', url_citation: { url: 'https://b.example/y', title: 'B' } },
                ],
              },
            },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.0123, server_tool_use_details: { web_search_requests: 3 } },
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

it('with webSearch the body carries the server tool and nothing deprecated', async () => {
  await chat({ model: 'oracle/model-a', user: 'Look it up.', webSearch: true });
  expect(sent[0].tools).toEqual([
    { type: 'openrouter:web_search', parameters: { engine: 'exa', max_results: 5, max_total_results: 15 } },
  ]);
  expect(sent[0].plugins).toBeUndefined();
  expect(sent[0].model).toBe('oracle/model-a');
});

it('returns the url citations, the search count and the cost', async () => {
  const res = await chat({ model: 'oracle/model-a', user: 'Look it up.', webSearch: true });
  expect(res.citations).toEqual([
    { url: 'https://a.example/x', title: 'A', content: 'About A' },
    { url: 'https://b.example/y', title: 'B', content: '' },
  ]);
  expect(res.searchCount).toBe(3);
  expect(res.usage.costUsd).toBe(0.0123);
});

it('chatJson passes webSearch through and keeps json_object', async () => {
  const res = await chatJson({ model: 'oracle/model-a', user: 'Look it up.', webSearch: true }, z.object({ ok: z.boolean() }));
  expect(sent[0].response_format).toEqual({ type: 'json_object' });
  expect(sent[0].tools).toHaveLength(1);
  expect(res.ok && res.citations?.length).toBe(2);
  expect(res.ok && res.searchCount).toBe(3);
});

it('without webSearch the body has no tools and the result has no citations', async () => {
  const res = await chat({ model: 'oracle/model-a', user: 'Hi.' });
  expect(sent[0].tools).toBeUndefined();
  expect('citations' in res).toBe(false);
});
