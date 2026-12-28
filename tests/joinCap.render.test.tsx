// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppContext } from '../src/client/appState.js';
import { RunPage } from '../src/client/pages/Run.js';
import { stubEventSource } from './helpers/fakeEventSource.js';
import { mounted } from './helpers/mounted.js';

/** The page of a walk's run names its join cap by today's config: "off" while nothing is joined (#4). */

const funnel = { channelsDiscovered: 3, channelsFetched: 3, channelsExpanded: 1, channelsGatedOut: 0, postsFetched: 9, postsAfterPrefilter: 8, postsAfterJev: 7, postsAfterLlm: 0, postsInDigest: 0 };
const run = {
  id: 'run_1', kind: 'walk', projectId: 'prj_1', projectName: 'Tides', status: 'done', phase: 'done', selectionId: null, digestId: null, error: null,
  stats: {
    funnel,
    cost: { jevCalls: 0, jevInputTokens: 0, jevCostUsd: 0, chatCalls: 0, chatInputTokens: 0, chatOutputTokens: 0, chatCostUsd: 0, totalUsd: 0 },
    depthReached: 1, startedAt: '2026-01-01T00:00:00Z', finishedAt: null, durationMs: null, llmFilterUsed: false,
    models: { planner: 'p', filter: 'f', writer: 'w', jev: 'j' }, lookbackHours: 168, appVersion: '0',
  },
};

afterEach(() => vi.unstubAllGlobals());

async function joinCapShown(joinPublicChannels: boolean) {
  stubEventSource();
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ run, channels: [], edges: [] })));
  const status = { config: { telegram: { joinPublicChannels, maxJoinsPerRun: 40 } } };
  const page = await mounted(
    <AppContext.Provider value={{ status: status as never, loading: false, refresh: async () => {}, setStatus: () => {} }}>
      <RunPage id="run_1" />
    </AppContext.Provider>,
  );
  await page.act(() => new Promise((r) => setTimeout(r, 20)));
  const label = [...page.box.querySelectorAll('*')].find((e) => e.children.length === 0 && e.textContent === 'join cap')!;
  const shown = label.parentElement!.textContent!.replace('join cap', '');
  await page.leave();
  return shown;
}

describe('the join cap on the page of a run', () => {
  it('is "off" while joining is off', async () => {
    expect(await joinCapShown(false)).toBe('off');
  });

  it('is the number while joining is on', async () => {
    expect(await joinCapShown(true)).toBe('40');
  });
});
