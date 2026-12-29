// A project's own values for the scope check (#148), folded, with the app's beside them.

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ProjectScopeSettings } from '../src/shared/scopeSettings.js';
import { AppContext } from '../src/client/appState.js';
import { claudeModels } from './helpers/claudeModels.js';
import { ProjectScopeCard, ScopeSwitches, settingsFrom, typedFrom } from '../src/client/settings/ProjectScope.js';

describe('the scope check in a project’s settings', () => {
  const html = renderToStaticMarkup(<ProjectScopeCard own={{ fitsShare: 0.9 }} app={{ readerModel: 'test/reader' }} saving={false} onSave={async () => null} />);

  it('is one folded part, with an explanation beside each value and the app’s values as placeholders', () => {
    expect(html).toContain('<details');
    expect(html).not.toContain('<details open');
    expect(html).toContain('Scope check');
    for (const placeholder of ['0.8', '0.5', '20', '300', '1200', '0.03']) expect(html).toContain(`placeholder="${placeholder}"`);
    expect(html).toContain('placeholder="test/reader"');
    expect(html.match(/aria-label="About /g)!.length).toBeGreaterThanOrEqual(8);
    expect(html).toContain('value="0.9"');
  });

  it.each([
    ['on the Claude subscription', true],
    ['on OpenRouter', false],
  ])('keeps the second model’s saved name, and says what is asked instead, %s', (_name, on) => {
    const card = renderToStaticMarkup(
      <AppContext.Provider value={{ status: null, loading: false, refresh: async () => {}, setStatus: () => {}, claude: claudeModels(on) }}>
        <ProjectScopeCard own={{ readerModel: 'test/mine' }} app={{ readerModel: 'test/reader' }} saving={false} onSave={async () => null} />
      </AppContext.Provider>,
    );
    expect(card).toContain('value="test/mine"');
    expect(card.includes('Claude Sonnet 5.5 is asked instead')).toBe(on);
    expect(/<input[^>]*disabled=""[^>]*value="test\/mine"/.test(card)).toBe(on);
  });

  it('says what its switches can do as the app’s are set', () => {
    const shown = (own: ProjectScopeSettings, app: Parameters<typeof ScopeSwitches>[0]['app']) => renderToStaticMarkup(<ScopeSwitches typed={typedFrom(own)} app={app} change={() => {}} />);
    expect(shown({}, { automatic: true, automaticDigest: false })).toContain('As in the app’s Settings: it waits for its button');
    expect(shown({}, { automatic: true, automaticDigest: true })).toContain('As in the app’s Settings: it starts by itself');
    // A switch that does nothing isn’t shown.
    const off = shown({ automaticDigest: true }, { automatic: false, automaticDigest: true });
    expect(off).toContain('switched off under Settings');
    expect(off).not.toMatch(/<input|<select/);
    expect(shown({ automatic: false }, { automatic: true, automaticDigest: true })).not.toContain('<select');
  });

  it('saves only what was typed, and reads back what it saved', () => {
    const typed = typedFrom({ automatic: false, mayMissShare: 0.4, words: ['pier', 'quay wall'] });
    expect(settingsFrom(typed)).toEqual({ automatic: false, mayMissShare: 0.4, words: ['pier', 'quay wall'] });
    expect(settingsFrom(typedFrom({}))).toEqual({});
  });
});
