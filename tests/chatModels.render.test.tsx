// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { ChatModelsCard } from '../src/client/settings/ChatModels.js';
import type { ChatModels, UsageStop } from '../src/shared/types.js';
import { mounted } from './helpers/mounted.js';

/** The switch “Chat models” on the Settings page (#176). */

const UNKNOWN: UsageStop = { on: true, percent: 80, used: null, resetsAt: null, reachedUntil: null, atOnce: 6 };

async function card(refusal: string | null, { start = 'openrouter', usage = UNKNOWN }: { start?: ChatModels['source']; usage?: UsageStop } = {}) {
  const posted: ChatModels[] = [];
  const stops: object[] = [];
  let source = start;
  let stop = usage;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (url === '/api/settings/usage-stop') {
      if (init?.method === 'POST') {
        const patch = JSON.parse(init.body as string) as object;
        stops.push(patch);
        stop = { ...stop, ...patch };
      }
      return reply(stop);
    }
    if (url !== '/api/settings/chat-models') return reply({ error: 'Not found' }, 404);
    if (init?.method !== 'POST') return reply({ source });
    const asked = JSON.parse(init.body as string) as ChatModels;
    posted.push(asked);
    if (refusal) return reply({ error: refusal }, 400);
    source = asked.source;
    return reply({ source });
  });
  const shown = await mounted(<ChatModelsCard />);
  return { shown, posted, stops };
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

  it.each<[string, UsageStop, string]>([
    ['says that the stop can’t work while the share isn’t known', UNKNOWN, 'can’t work yet'],
    ['shows the share of the week and when it resets', { ...UNKNOWN, used: 0.63, resetsAt: 1900000000 }, '63% of the weekly usage limit is used. It resets on 2030-03-17 17:46 UTC.'],
  ])('%s', async (_name, usage, words) => {
    const { shown, stops } = await card(null, { start: 'claude', usage });
    expect(shown.text()).toContain(words);
    expect(shown.text()).toContain('Up to 6 requests');
    expect(shown.text()).toContain('may be paid');

    await shown.enter(shown.box.querySelector<HTMLInputElement>('input[type=number]')!, '70');
    await shown.act(() => shown.box.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
    expect(stops).toEqual([{ percent: 70 }, { on: false }]);
    await shown.leave();
  });

  it.each<[string, Partial<UsageStop>, string | null]>([
    ['nothing of a plan that was never used', {}, null],
    ['the usage stop while a share is known', { used: 0.63, resetsAt: 1900000000 }, '63% of the weekly usage limit is used'],
    ['the usage stop while a limit is reached', { reachedUntil: 1899600000 }, 'Claude isn’t asked until 2030-03-13 02:40 UTC'],
  ])('shows on OpenRouter %s', async (_name, known, words) => {
    const { shown } = await card(null, { usage: { ...UNKNOWN, ...known } });
    expect(shown.text().includes('Stop before the limit')).toBe(words !== null);
    if (words) expect(shown.text()).toContain(words);
    await shown.leave();
  });

  it('says why it stays on OpenRouter', async () => {
    const { shown } = await card('The chat models stay on OpenRouter. Nobody is logged in.');

    await shown.click('Claude subscription');
    expect(shown.text()).toContain('Nobody is logged in.');
    await shown.leave();
  });
});
