import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AppVersion } from '../src/client/AppVersion.js';

describe('app-wide version display', () => {
  it('renders the version text when there is one', () => {
    const html = renderToStaticMarkup(<AppVersion version="1.2.3" />);
    expect(html).toContain('1.2.3');
  });

  it('renders nothing when the version is absent', () => {
    expect(renderToStaticMarkup(<AppVersion version={null} />)).toBe('');
    expect(renderToStaticMarkup(<AppVersion version={undefined} />)).toBe('');
  });

  it('has a compact form that still carries the version', () => {
    expect(renderToStaticMarkup(<AppVersion version="1.2.3" compact />)).toContain('1.2.3');
  });
});
