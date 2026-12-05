import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DigestVersion } from '../src/client/DigestVersion.js';

describe('digest sidebar version row', () => {
  it('renders the version text when the digest meta has one', () => {
    const html = renderToStaticMarkup(<DigestVersion version="1.2.3" />);
    expect(html).toContain('1.2.3');
  });

  it('renders nothing, no heading or placeholder, when the version is absent', () => {
    expect(renderToStaticMarkup(<DigestVersion version={undefined} />)).toBe('');
    expect(renderToStaticMarkup(<DigestVersion version={null} />)).toBe('');
    expect(renderToStaticMarkup(<DigestVersion version="" />)).toBe('');
  });
});
