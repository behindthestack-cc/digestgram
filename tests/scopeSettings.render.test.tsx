// A project's own values for the scope check (#148), folded, with the app's beside them.

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ProjectScopeCard, settingsFrom, typedFrom } from '../src/client/settings/ProjectScope.js';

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

  it('saves only what was typed, and reads back what it saved', () => {
    const typed = typedFrom({ automatic: false, mayMissShare: 0.4, words: ['pier', 'quay wall'] });
    expect(settingsFrom(typed)).toEqual({ automatic: false, mayMissShare: 0.4, words: ['pier', 'quay wall'] });
    expect(settingsFrom(typedFrom({}))).toEqual({});
  });
});
