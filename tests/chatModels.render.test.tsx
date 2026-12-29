// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/client/App.js';
import { claudeModels } from './helpers/claudeModels.js';
import { ChatModelsCard } from '../src/client/settings/ChatModels.js';
import type { ChatModels, UsageStop } from '../src/shared/types.js';
import { SelectionView } from '../src/client/pages/Selection.js';
import type { SelectionDetail } from '../src/shared/collections.js';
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

const STATUS = {
  telegram: { authorized: true, hasCredentials: true, user: null, pendingAuth: null, phone: null, credentialsSource: null },
  openrouter: { hasKey: true, keySource: 'env', models: { planner: 'test/planner', filter: 'test/filter', writer: 'test/writer', jev: 'test/jev' } },
  ready: true,
  config: {
    scopeCheck: { readerModel: 'test/second' },
    crawl: { maxDepth: 1, maxSimilarPerChannel: 1, maxChannelsTotal: 1, postsPerChannel: 1, lookbackHours: 24, expandMinKeptPosts: 1, expandMinChannelScore: 0.5 },
    prefilter: { nearDuplicateThreshold: 0.9 },
    llm: { plannerModel: 'test/planner', filterModel: 'test/filter', proofreadModel: '', writerModel: 'test/writer', readerModel: '', reconcilerModel: '', writerMaxTokens: 100 },
    jev: { model: 'test/jev', relevanceThreshold: 0.5, minSignal: 1 },
    selection: { relevanceThreshold: 0.5, minSignal: 1, from: { relevanceThreshold: 'config', minSignal: 'config' } },
  },
};
const EFFORTS = { reasoningEffort: 'low', plannerReasoningEffort: 'high', readerReasoningEffort: 'low', reconcilerReasoningEffort: 'low' };
const SOURCES = Object.fromEntries(Object.keys(EFFORTS).map((k) => [k, 'yaml']));

describe('the pages that name the chat models', () => {
  it.each([
    ['name what config.yaml names on OpenRouter', false, ['plannertest/planner', 'readertest/filter', 'writertest/writer', 'With the writer minimax/minimax-m4'], ['readerClaude Haiku 4.5', 'plannerClaude', 'With the writer Claude']],
    ['name the models that are asked on the Claude subscription', true, ['plannerClaude Sonnet 5.5', 'readerClaude Haiku 4.5', 'With the writer Claude Sonnet 5.5, minimal is sent as low'], ['test/planner', 'test/writer', 'test/filter', 'minimax']],
  ])('%s', async (_name, on, said, unsaid) => {
    vi.stubGlobal('fetch', async (url: string) => {
      const body = {
        '/api/status': STATUS,
        '/api/version': { version: '1.0.0' },
        '/api/settings': { ...EFFORTS, source: SOURCES, yaml: EFFORTS },
        '/api/settings/claude-models': claudeModels(on),
        '/api/settings/chat-models': { source: on ? 'claude' : 'openrouter' },
        '/api/settings/usage-stop': UNKNOWN,
        '/api/scope-check/settings': { automatic: false, automaticDigest: false },
      }[url.split('?')[0]!];
      return new Response(JSON.stringify(body ?? { error: 'Not found' }), { status: body ? 200 : 404 });
    });
    window.location.hash = '#/settings';
    const shown = await mounted(<App />);
    await vi.waitFor(async () => {
      await shown.act();
      expect(shown.text()).toContain('Read-only — these live in config/config.yaml.');
    });
    // The cards’ text and the footer’s.
    const text = shown.text();
    for (const words of said) expect(text).toContain(words);
    for (const words of unsaid) expect(text).not.toContain(words);
    await shown.leave();
  });
});

describe('the Claude model of each role on the Settings page', () => {
  async function roles(refusal: string | null) {
    const posted: object[] = [];
    let view = claudeModels(true);
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
      if (url === '/api/settings/usage-stop') return reply(UNKNOWN);
      if (url === '/api/settings/chat-models') return reply({ source: 'claude' });
      if (url !== '/api/settings/claude-models') return reply({ error: 'Not found' }, 404);
      if (init?.method !== 'POST') return reply(view);
      const asked = JSON.parse(init.body as string) as { role: 'reader'; model: string | null };
      posted.push(asked);
      if (refusal) return reply({ error: refusal }, 400);
      view = { ...view, roles: { ...view.roles, [asked.role]: { ...view.roles[asked.role], model: asked.model ?? view.roles[asked.role].usual } } };
      return reply(view);
    });
    const shown = await mounted(<ChatModelsCard />);
    const field = (label: string) => [...shown.box.querySelectorAll('label')].find((l) => l.textContent!.startsWith(label))!.querySelector('input')!;
    return { shown, posted, field };
  }

  it('takes another exact version, and goes back to the default', async () => {
    const { shown, posted, field } = await roles(null);
    expect(field('Reader').value).toBe('claude-haiku-4-5-20251001');
    await shown.enter(field('Writer'), 'claude-opus-5-6');
    expect(shown.text()).toContain('Claude Opus 5.6');
    await shown.click('Back to claude-haiku-5-5');
    expect(posted).toEqual([{ role: 'writer', model: 'claude-opus-5-6' }, { role: 'reader', model: null }]);
    expect(field('Reader').value).toBe('claude-haiku-5-5');
    await shown.leave();
  });

  it('says why a model isn’t taken, and shows the one that stays', async () => {
    const { shown, field } = await roles('claude-nothing-9-9 wasn’t saved.');
    await shown.enter(field('Planner'), 'claude-nothing-9-9');
    expect(shown.text()).toContain('claude-nothing-9-9 wasn’t saved.');
    expect(field('Planner').value).toBe('claude-sonnet-5-5');
    await shown.leave();
  });
});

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
