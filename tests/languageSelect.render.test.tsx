import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LanguageSelect } from '../src/client/LanguageSelect.js';
import { LANGUAGES, LANGUAGE_CODES } from '../src/shared/languages.js';

const render = (value: string) => renderToStaticMarkup(<LanguageSelect value={value} onChange={() => {}} />);

describe('the digest language select (wizard and Project page)', () => {
  it('offers auto and every language of the table, uk included', () => {
    const html = render('auto');
    expect(html).toContain('<option value="auto"');
    for (const code of LANGUAGE_CODES) expect(html).toContain(`<option value="${code}"`);
    expect(html).toContain('>Ukrainian</option>');
    expect(html.match(/<option /g)).toHaveLength(LANGUAGE_CODES.length + 1);
  });

  it('labels each option with the English label', () => {
    const html = render('auto');
    for (const e of Object.values(LANGUAGES)) expect(html).toContain(`>${e.label}</option>`);
  });

  it('selects the stored value', () => {
    expect(render('pt')).toMatch(/<option value="pt" selected="">Portuguese<\/option>/);
    expect(render('auto')).toMatch(/<option value="auto" selected="">/);
  });

  it.each(['klingon', 'ja'])('shows a stored value outside the table (%s) as its own selected option, as the writer is told it', (value) => {
    const html = render(value);
    expect(html).toContain(`<option value="${value}" selected="">${value}</option>`);
    expect(html).not.toMatch(/<option value="auto" selected/);
    expect(html.match(/<option /g)).toHaveLength(LANGUAGE_CODES.length + 2);
  });

  it('shows a blank stored value as auto', () => {
    expect(render('')).toMatch(/<option value="auto" selected="">auto<\/option>/);
  });
});
