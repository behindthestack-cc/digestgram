// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { ChatModelsCard } from '../src/client/settings/ChatModels.js';
import type { ChatModels } from '../src/shared/types.js';
import { mounted } from './helpers/mounted.js';

/** The switch “Chat models” on the Settings page (#176). */

async function card(refusal: string | null) {
  const posted: ChatModels[] = [];
  let source: ChatModels['source'] = 'openrouter';
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (url !== '/api/settings/chat-models') return reply({ error: 'Not found' }, 404);
    if (init?.method !== 'POST') return reply({ source });
    const asked = JSON.parse(init.body as string) as ChatModels;
    posted.push(asked);
    if (refusal) return reply({ error: refusal }, 400);
    source = asked.source;
    return reply({ source });
  });
  const shown = await mounted(<ChatModelsCard />);
  return { shown, posted };
}

describe('the switch of the chat models on the Settings page', () => {
  it('names the models it would ask, turns to the subscription and back', async () => {
    const { shown, posted } = await card(null);

    expect(shown.text()).toContain('Claude Sonnet 5.5');
    expect(shown.text()).toContain('Claude Haiku 5.5');
    await shown.click('Claude subscription');
    await shown.click('OpenRouter');
    expect(posted).toEqual([{ source: 'claude' }, { source: 'openrouter' }]);
    await shown.leave();
  });

  it('says why it stays on OpenRouter', async () => {
    const { shown } = await card('The chat models stay on OpenRouter. Nobody is logged in.');

    await shown.click('Claude subscription');
    expect(shown.text()).toContain('Nobody is logged in.');
    await shown.leave();
  });
});
