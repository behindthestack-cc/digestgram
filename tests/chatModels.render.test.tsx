// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { ChatModelsCard } from '../src/client/settings/ChatModels.js';
import type { ChatModels } from '../src/shared/types.js';
import { SelectionView } from '../src/client/pages/Selection.js';
import type { SelectionDetail } from '../src/shared/collections.js';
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

describe('where a selection offers a question', () => {
  const selection = { id: 'sel_1', status: 'finished', createdAt: '2026-03-01T10:00:00.000Z', digests: [], snapshot: null, projectId: 'prj_1', projectName: 'Rock pools',
    stages: { read: 20, droppedByPrefilter: 0, withoutAnswer: 0, droppedByJev: 8, kept: 12 },
    collection: { id: 'col_1', name: null, status: 'finished', window: { hours: { value: 168 }, sinceUnix: { value: 1 } } } } as unknown as SelectionDetail;

  it.each([
    ['openrouter', 'It costs money.'],
    ['claude', 'It uses your Claude subscription.'],
  ] as const)('with the chat models on %s says “%s”', async (source, words) => {
    vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(url === '/api/settings/chat-models' ? { source } : {}), { status: url === '/api/settings/chat-models' ? 200 : 404 }));
    const shown = await mounted(<SelectionView selection={selection} />);
    expect(shown.text()).toContain(`you get a table of quotes. ${words}`);
    await shown.leave();
  });
});
