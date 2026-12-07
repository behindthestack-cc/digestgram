import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BriefView } from '../src/client/BriefView.js';
import type { ProjectBrief } from '../src/shared/types.js';

const BRIEF: ProjectBrief = {
  description: 'd',
  answers: [],
  keywords: ['rates'],
  topicStatement: 'Monetary policy news.',
  coverage: ['Rate decisions', 'Inflation'],
  sections: ['Decisions', 'Markets', 'Outlook'],
  filterRules: ['Drop posts that sell courses'],
  sourceNote: 'Mostly official bank channels.',
};

describe('Brief read view', () => {
  it('shows ranked coverage, sections and the source note', () => {
    const html = renderToStaticMarkup(<BriefView brief={BRIEF} />);
    expect(html).toMatch(/<ol[^>]*>\s*<li[^>]*>Rate decisions<\/li><li[^>]*>Inflation<\/li><\/ol>/);
    for (const t of ['Coverage', 'Sections', 'Source note', 'Decisions', 'Markets', 'Outlook', 'Mostly official bank channels.']) {
      expect(html).toContain(t);
    }
  });

  it('leaves the blocks out for an old brief and shows its exclusions as filter rules', () => {
    const html = renderToStaticMarkup(
      <BriefView brief={{ description: '', answers: [], keywords: [], topicStatement: 'T', exclusions: ['crypto'] }} />,
    );
    expect(html).not.toContain('Coverage');
    expect(html).not.toContain('Source note');
    expect(html).toContain('Filter rules');
    expect(html).toContain('crypto');
  });
});
