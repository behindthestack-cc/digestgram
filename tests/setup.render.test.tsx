// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { AppContext } from '../src/client/appState.js';
import { SetupPage } from '../src/client/pages/Setup.js';
import type { SetupStatus } from '../src/shared/types.js';
import { mounted } from './helpers/mounted.js';

/** The setup page's login step (#139): a pause can leave the app logged in without knowing the name. */

async function page(authorized: boolean) {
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
