// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { AppContext } from '../src/client/appState.js';
import { SetupPage } from '../src/client/pages/Setup.js';
import type { ClaudeCodeStatus, SetupStatus } from '../src/shared/types.js';
import { claudeModels } from './helpers/claudeModels.js';
import { mounted } from './helpers/mounted.js';

/**
 * The setup page's login step (#139): a pause can leave the app logged in without knowing the name.
 * And what it says of the Claude subscription (#175).
 */

/** Answers the page's two requests about Claude Code, and no other: what it finds on opening, and what the test finds. */
function claudeCode(found: ClaudeCodeStatus, tested: ClaudeCodeStatus = found) {
  const answers: Record<string, ClaudeCodeStatus> = { 'GET /api/setup/claude-code': found, 'POST /api/setup/claude-code/test': tested };
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const answer = answers[`${init?.method ?? 'GET'} ${url}`];
    return new Response(JSON.stringify(answer ?? { error: 'Not found' }), { status: answer ? 200 : 404 });
  });
}

async function page(authorized: boolean, found: ClaudeCodeStatus = { state: 'not-installed', plan: null }, tested?: ClaudeCodeStatus) {
  claudeCode(found, tested);
  const status = {
    telegram: { hasCredentials: true, credentialsSource: 'file', authorized, phone: null, user: null, pendingAuth: false },
    openrouter: { hasKey: false },
  } as unknown as SetupStatus;
  const app = { status, refresh: async () => {}, setStatus: () => {} };
  const shown = await mounted(
    <AppContext.Provider value={app as never}>
      <SetupPage />
    </AppContext.Provider>,
  );
  // Without a login the page opens at this step; with one it opens at the next.
  if (authorized) await shown.click('Telegram login');
  return shown;
}

describe('the setup page', () => {
  it('says connected when the name is not known, and asks for no phone number', async () => {
    const shown = await page(true);

    expect(shown.text()).toContain('Connected');
    expect(shown.text()).toContain('Logged in.');
    expect(shown.text()).toContain('Continue to OpenRouter');
    expect(shown.text()).toContain('Log out');
    expect(shown.text()).not.toContain('Phone number');
    await shown.leave();
  });

  it('shows the form for the phone number when nobody is logged in', async () => {
    const shown = await page(false);

    expect(shown.text()).toContain('Phone number');
    expect(shown.text()).not.toContain('Connected');
    await shown.leave();
  });
});

describe('the setup page: the Claude subscription', () => {
  it.each<[ClaudeCodeStatus, string[]]>([
    [{ state: 'not-installed', plan: null }, ['not installed', 'https://claude.ai/install.sh', 'claude auth login']],
    [{ state: 'not-logged-in', plan: null }, ['nobody is logged in', 'claude auth login', 'Docker', 'claude setup-token', 'CLAUDE_CODE_OAUTH_TOKEN']],
    [{ state: 'untested', plan: 'pro' }, ['installed and logged in', 'Plan: Pro']],
    [{ state: 'working', plan: null }, ['Claude Code answers']],
    [{ state: 'not-answering', why: 'refused', plan: null }, ['refused', 'claude auth login', 'claude setup-token']],
    [{ state: 'not-answering', why: 'outdated', plan: null }, ['Update Claude Code', 'too old', 'claude update']],
    [{ state: 'not-answering', why: 'paid-login', plan: null }, ['costs dollars', 'claude auth login']],
    [{ state: 'not-answering', why: 'usage-limit', until: 1900000000, plan: 'max' }, ['Limit reached', 'A usage limit of your plan is reached. It resets on 2030-03-17 17:46 UTC.', 'Plan: Max']],
    [{ state: 'not-answering', why: 'no-reply', plan: 'max' }, ['did not answer', 'claude -p "ok?"', 'Plan: Max']],
  ])('says what %j means and what to do', async (found, words) => {
    const shown = await page(false, found);

    for (const word of words) expect(shown.text()).toContain(word);
    await shown.leave();
  });

  it('shows what the test request found', async () => {
    const shown = await page(false, { state: 'untested', plan: 'pro' }, { state: 'working', plan: 'pro' });
    expect(shown.text()).not.toContain('Claude Code answers');

    await shown.click('Test connection');

    expect(shown.text()).toContain('Claude Code answers');
    await shown.leave();
  });
});

describe('the setup page: the pipeline', () => {
  it.each([
    ['OpenRouter', false, ['test/reader', 'test/writer'], 'Claude Haiku'],
    ['the Claude subscription', true, ['Claude Haiku 4.5', 'Claude Sonnet 5.5'], 'test/'],
  ])('names the models that are asked on %s', async (_source, on, named, other) => {
    claudeCode({ state: 'not-installed', plan: null });
    const status = {
      telegram: { hasCredentials: true, authorized: true, phone: null },
      openrouter: { hasKey: true, models: { writer: 'test/writer', jev: 'jev' } },
      config: { llm: { readerModel: 'test/reader', filterModel: 'test/filter' } },
    };
    const shown = await mounted(
      <AppContext.Provider value={{ status, refresh: async () => {}, setStatus: () => {}, claude: claudeModels(on) } as never}>
        <SetupPage />
      </AppContext.Provider>,
    );
    for (const name of named) expect(shown.text()).toContain(name);
    expect(shown.text()).not.toContain(other);
    // The button asks OpenRouter's models in either case.
    expect(shown.text()).toContain(on ? 'Test OpenRouter' : 'Test models');
    await shown.leave();
  });
});
