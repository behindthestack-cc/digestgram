import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InterviewSummaryEditor } from '../src/client/Interview.js';
import type { InterviewSummary } from '../src/shared/planner.js';

const noop = () => {};

const SUMMARY: InterviewSummary = {
  language: 'de',
  topicStatement: 'Fintech-Nachrichten aus dem DACH-Raum.',
  coverage: ['Zahlungen', 'Regulierung', 'Finanzierung', 'Banken', 'Krypto', 'Start-ups', 'Recht'],
  sections: ['Zahlungen', 'Regulierung', 'Finanzierung'],
  filterRules: ['Drop posts that advertise courses'],
  sourceNote: 'Meist Branchenkanäle.',
  keywords: ['fintech', 'zahlungen'],
};

const render = (props: Partial<Parameters<typeof InterviewSummaryEditor>[0]> = {}) =>
  renderToStaticMarkup(
    <InterviewSummaryEditor
      summary={SUMMARY}
      builtWithoutPlanner={false}
      correctionUsed={false}
      busy={false}
      onChange={noop}
      onCorrect={noop}
      onConfirm={noop}
      {...props}
    />,
  );

describe('the interview summary editor', () => {
  it('makes every field editable, with all coverage topics shown', () => {
    const html = render();
    expect(html).toMatch(/<textarea[^>]*>Fintech-Nachrichten aus dem DACH-Raum\.<\/textarea>/);
    expect(html).toMatch(/<textarea[^>]*>Meist Branchenkanäle\.<\/textarea>/);
    for (const t of SUMMARY.coverage) expect(html).toContain(`>${t}</textarea>`);
    expect(html).toContain('>Drop posts that advertise courses</textarea>');
    expect(html).toContain('>fintech<');
    expect(html.match(/aria-label="Move coverage topic up"/g)).toHaveLength(7);
    expect(html).toContain('German');
  });

  it('shows the brief check warnings in the Project page editor\'s warning display', () => {
    const region = render().match(/data-brief-warnings[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '';
    expect(region).toMatch(/coverage/i);
    expect(region).toContain('<li>');
  });

  it('flags a summary built without the planner', () => {
    expect(render()).not.toContain('Built without the planner');
    expect(render({ builtWithoutPlanner: true })).toContain('Built without the planner');
  });

  it('offers no "Not quite" box for a summary built without the planner, which could not apply it', () => {
    const html = render({ builtWithoutPlanner: true });
    expect(html).not.toContain('aria-label="Not quite"');
    expect(html).not.toContain('The correction round was used');
  });

  it('offers the "Not quite" box once and hides it after the correction was used', () => {
    expect(render()).toContain('Not quite');
    expect(render()).toContain('aria-label="Not quite"');
    const used = render({ correctionUsed: true });
    expect(used).not.toContain('aria-label="Not quite"');
    expect(used).toContain('The correction round was used');
  });

  it('confirms to move on to seeds', () => {
    expect(render()).toContain('Choose seed channels');
  });
});
