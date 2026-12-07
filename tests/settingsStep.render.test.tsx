import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DigestLanguageField, LanguageAndLookback } from '../src/client/SettingsStepFields.js';
import type { ProjectBrief } from '../src/shared/types.js';

const noop = () => {};

const BRIEF: ProjectBrief = {
  description: 'Fintech im DACH-Raum.',
  answers: [],
  keywords: ['fintech'],
  topicStatement: 'Fintech-Nachrichten aus dem deutschsprachigen Raum.',
  coverage: ['Zahlungen und Banken', 'Regulierung der Finanzmärkte'],
  sections: ['Zahlungen', 'Regulierung', 'Finanzierung'],
  filterRules: ['Beiträge verwerfen, die Kurse für Anfänger bewerben'],
  sourceNote: 'Die meisten Kanäle sind Branchenmedien aus Deutschland und der Schweiz.',
};

const render = (props: Partial<Parameters<typeof LanguageAndLookback>[0]> = {}) =>
  renderToStaticMarkup(
    <LanguageAndLookback
      language="de"
      lookbackHours={168}
      defaultLookbackHours={168}
      brief={BRIEF}
      onLanguage={noop}
      onLookback={noop}
      {...props}
    />,
  );

describe('the settings step: digest language and lookback', () => {
  it('prefills the digest language from the summary, from the shared language select', () => {
    const html = render();
    expect(html).toMatch(/<option value="de" selected="">German/);
    expect(html).toContain('<option value="auto"');
  });

  it('shows no language warning while the language fits the brief', () => {
    expect(render()).not.toContain('<li>');
  });

  it('warns about the mismatch when the language is changed away from the brief\'s', () => {
    const html = render({ language: 'es' });
    const region = html.match(/data-brief-warnings[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '';
    expect(region).toMatch(/Language: .*German, unlike the digest language \(Spanish\)/);
  });

  it('shows only the language rule, not the other brief check warnings', () => {
    const weak = { ...BRIEF, sections: ['Eins'] };
    expect(render({ language: 'es', brief: weak })).not.toContain('Sections:');
  });

  it('shows the lookback with the config default and never as an interview question', () => {
    const html = render({ lookbackHours: 72 });
    expect(html).toContain('Lookback');
    expect(html).toMatch(/<option value="72" selected="">/);
    expect(html).toMatch(/Default: 7 days|default.*7 days/i);
  });
});

describe('the digest language field on the Project page', () => {
  const field = (language: string, brief = BRIEF) =>
    renderToStaticMarkup(<DigestLanguageField language={language} brief={brief} onChange={noop} />);

  it('warns when the language is changed after the brief was written (story 22)', () => {
    const region = field('es').match(/data-brief-warnings[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '';
    expect(region).toMatch(/Language: .*German, unlike the digest language \(Spanish\)/);
  });

  it('shows no warning while the language fits the brief, and only the language rule', () => {
    expect(field('de')).not.toContain('<li>');
    expect(field('es', { ...BRIEF, sections: ['Eins'] })).not.toContain('Sections:');
  });
});
