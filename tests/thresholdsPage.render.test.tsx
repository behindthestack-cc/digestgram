import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Thresholds } from '../src/client/settings/Thresholds.js';

/** The thresholds on the Settings page: the walk's, a new selection's, and where those come from (#114). */

describe('the thresholds on the Settings page', () => {
  const html = renderToStaticMarkup(
    <Thresholds
      walk={{ relevanceThreshold: 0.55, minSignal: 0.35 }}
      selection={{ relevanceThreshold: 0.3, minSignal: 0.2, from: { relevanceThreshold: 'default', minSignal: 'config' } }}
    />,
  );

  it('shows both pairs and where each value of the selection comes from', () => {
    for (const words of ['walk: Jev relevance ≥', '0.55', '0.35', 'selection: relevance ≥', '0.3', 'the default', '0.2', 'selection.* in config.yaml']) {
      expect(html).toContain(words);
    }
  });

  it('says in one sentence what lower values mean', () => {
    expect(html.match(/Lower values keep more/g)).toHaveLength(1);
  });
});
