import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BriefEditor } from '../src/client/BriefEditor.js';
import type { ProjectBrief } from '../src/shared/types.js';

const noop = () => {};

const NEW_BRIEF: ProjectBrief = {
  description: 'I follow central banks closely.',
  answers: [{ questionId: 'q1', question: 'Which banks?', answer: 'ECB and Fed', how: 'own' }],
  keywords: ['rates', 'inflation'],
  topicStatement: 'Monetary policy news.',
  coverage: ['Rate decisions', 'Inflation'],
  sections: ['Decisions', 'Markets', 'Outlook'],
  filterRules: ['Drop posts that sell courses'],
  sourceNote: 'Mostly official bank channels.',
};
const OLD_BRIEF: ProjectBrief = {
  description: 'Old project',
  answers: [],
  keywords: ['rates'],
  topicStatement: 'Monetary policy',
  exclusions: ['crypto', 'memes'],
};

const render = (brief: ProjectBrief, props: Partial<Parameters<typeof BriefEditor>[0]> = {}) =>
  renderToStaticMarkup(<BriefEditor brief={brief} onSave={noop} {...props} />);

describe('Brief editor', () => {
  it('shows every field of the brief', () => {
    const html = render(NEW_BRIEF);
    expect(html).toMatch(/<textarea[^>]*>Monetary policy news\.<\/textarea>/);
    expect(html).toMatch(/<textarea[^>]*>Mostly official bank channels\.<\/textarea>/);
    for (const v of ['Rate decisions', 'Inflation', 'Decisions', 'Markets', 'Outlook', 'Drop posts that sell courses']) {
      expect(html).toContain(`value="${v}"`);
    }
    for (const k of ['rates', 'inflation']) expect(html).toContain(`>${k}<`);
    for (const label of ['Topic statement', 'Source note', 'Coverage', 'Sections', 'Filter rules', 'Keywords']) {
      expect(html).toContain(label);
    }
  });

  it('lets coverage be reordered and removed', () => {
    const html = render(NEW_BRIEF);
    expect(html.match(/aria-label="Move coverage topic up"/g)).toHaveLength(2);
    expect(html.match(/aria-label="Move coverage topic down"/g)).toHaveLength(2);
    expect(html.match(/aria-label="Remove coverage topic"/g)).toHaveLength(2);
    // the first topic cannot move up, the last cannot move down
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Move coverage topic up"/);
  });

  it('shows an old brief\'s exclusions as filter rules', () => {
    const html = render(OLD_BRIEF);
    expect(html).toContain('value="crypto"');
    expect(html).toContain('value="memes"');
    expect(html).not.toMatch(/exclusion/i);
  });

  it('keeps the description and answers read-only and collapsed', () => {
    const html = render(NEW_BRIEF);
    expect(html).toMatch(/<details>/);
    expect(html).not.toMatch(/<details[^>]*open/);
    expect(html).toContain('I follow central banks closely.');
    expect(html).toContain('ECB and Fed');
    expect(html).not.toMatch(/<(textarea|input)[^>]*>[^<]*I follow central banks/);
    expect(html).not.toMatch(/value="ECB and Fed"/);
  });

  it('has a Save button, a place for warnings and no re-interview action', () => {
    const html = render(NEW_BRIEF, { warnings: ['Too many topics'] });
    expect(html).toContain('Save brief');
    expect(html).toContain('data-brief-warnings');
    expect(html).toContain('Too many topics');
    expect(html).not.toMatch(/interview/i);
  });

  it('shows the brief check\'s warnings live and still offers Save', () => {
    const weak: ProjectBrief = { ...NEW_BRIEF, sections: ['Decisions'], filterRules: ['Ads and sponsored content'] };
    const html = render(weak, { language: 'en' });
    const region = html.match(/data-brief-warnings[^>]*>([\s\S]*?)<details/)?.[1] ?? '';
    expect(region).toMatch(/Sections/);
    expect(region).toContain('Ads and sponsored content');
    expect(html).toContain('Save brief');
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>[^<]*Save brief/);
  });

  it('shows no warnings for a good brief', () => {
    const html = render(NEW_BRIEF, { language: 'en' });
    expect(html.match(/data-brief-warnings[^>]*>([\s\S]*?)<details/)?.[1]).not.toContain('<li>');
  });

  it('checks an old brief\'s exclusions as filter rules', () => {
    const html = render(OLD_BRIEF, { language: 'en' });
    expect(html).toContain('&quot;crypto&quot;');
    expect(html).toContain('Filter rule should start with');
    expect(html).not.toContain('Sections:');
  });
});
