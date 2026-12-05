import { describe, expect, it } from 'vitest';
import { escapeHtml, inline, renderDigestHtml, type SourceInfo } from '../src/server/pipeline/renderer.js';
import type { DigestDoc, DigestMeta } from '../src/shared/types.js';

const sources = new Map<string, SourceInfo>([
  [
    '10:5',
    {
      url: 'https://t.me/somechannel/5',
      channel: 'Some Channel',
      username: 'somechannel',
      date: 1_760_000_000,
      views: 1234,
      text: 'The regulator published the new rules for cross-border transfers.',
    },
  ],
]);

const meta: DigestMeta = {
  projectName: 'Payments bubble',
  topicStatement: 'Cross-border payments regulation',
  windowFrom: '2026-12-01 00:00 UTC',
  windowTo: '2026-12-04 00:00 UTC',
  channelsCount: 12,
  postsConsidered: 840,
  postsInDigest: 14,
  models: { writer: 'minimax/minimax-m4', filter: 'minimax/minimax-m3.1-flash', jev: 'typesafe/jev-1.14' },
  costUsd: 0.0421,
  generatedAt: '2026-12-04 12:00 UTC',
  depth: 2,
};

const doc: DigestDoc = {
  title: 'Regulators tighten cross-border rules',
  subtitle: 'What changed this week',
  summary: 'Three regulators published rules; one channel calls the timing coordinated.',
  themes: ['regulation', 'transfers'],
  sections: [
    {
      id: 'what_happened',
      heading: 'What happened',
      blocks: [
        { type: 'paragraph', text: 'The **regulator** published rules. See https://example.com/report' },
        { type: 'bullets', items: ['First point', 'Second point'] },
        { type: 'quote', text: 'The rules are coordinated.', postId: '10:5' },
        { type: 'callout', title: 'Why it matters', text: 'Compliance teams must adapt.' },
      ],
    },
  ],
  notable: [{ postId: '10:5', why: 'First detailed breakdown.' }],
};

describe('escapeHtml', () => {
  it('escapes every dangerous character', () => {
    expect(escapeHtml(`<img src=x onerror="alert('x')">&`)).toBe(
      '&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt;&amp;',
    );
  });
});

describe('inline', () => {
  it('escapes untrusted text', () => {
    expect(inline('<script>alert(1)</script>')).not.toContain('<script>');
  });

  it('renders bold, italic, code and newlines', () => {
    expect(inline('a **b** c *d* `e`\nf')).toBe('a <strong>b</strong> c <em>d</em> <code>e</code><br />f');
  });

  it('linkifies bare urls and shortens the label', () => {
    const html = inline('see https://example.com/a/very/long/path/that/keeps/going/forever/yes');
    expect(html).toContain('href="https://example.com/a/very/long/path/that/keeps/going/forever/yes"');
    const label = /<a [^>]*>([^<]+)<\/a>/.exec(html)?.[1] ?? '';
    expect(label.startsWith('example.com/a/very/long/path')).toBe(true);
    expect(label.endsWith('…')).toBe(true);
    expect(label.length).toBeLessThanOrEqual(48);
  });

  it('renders markdown links and refuses dangerous schemes', () => {
    expect(inline('[report](https://example.com/r)')).toContain('>report</a>');
    expect(inline('[x](javascript:alert(1))')).not.toContain('href');
  });
});

describe('renderDigestHtml', () => {
  const html = renderDigestHtml({ doc, meta, sources });

  it('produces a complete standalone document', () => {
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('</html>');
    expect(html).toContain('<title>Regulators tighten cross-border rules</title>');
  });

  it('includes the masthead, table of contents and metadata', () => {
    expect(html).toContain('Payments bubble · digestgram');
    expect(html).toContain('href="#what-happened"');
    expect(html).toContain('12 channels');
    expect(html).toContain('840 posts read');
    expect(html).toContain('minimax/minimax-m4');
  });

  it('links quotes and notable posts to their source', () => {
    expect(html).toContain('https://t.me/somechannel/5');
    expect(html).toContain('First detailed breakdown.');
    expect(html).toContain('1,234 views');
  });

  it('never leaks unescaped model output', () => {
    const evil = renderDigestHtml({
      doc: {
        ...doc,
        title: '<script>alert(1)</script>',
        sections: [{ id: 's', heading: 'h', blocks: [{ type: 'paragraph', text: '<img src=x onerror=alert(1)>' }] }],
      },
      meta,
      sources,
    });
    expect(evil).not.toContain('<script>alert(1)</script>');
    expect(evil).not.toContain('<img src=x onerror=alert(1)>');
  });
});
