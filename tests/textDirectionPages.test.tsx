import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InlineList } from '../src/client/ui.js';
import { AnalysisBody } from '../src/client/questions/AnalysisBody.js';
import { toHtml, toMarkdown, type Block } from '../src/server/export/doc.js';
import { renderDigestHtml } from '../src/server/pipeline/renderer.js';
import { withDirections } from '../src/shared/storedDigest.js';
import { modelTextDirection } from '../src/shared/textDirection.js';
import type { AnalysisView, FindingView } from '../src/shared/questions.js';
import type { DigestDoc, DigestMeta } from '../src/shared/types.js';

/** Where a model's text is shown or exported, it stands in the direction of its language (#162). */

const PERSIAN_NAME_FIRST = 'رضا Karimi said the pier stays closed.';
const ENGLISH_NAME_FIRST = 'Portside گزارش داد که اسکله بسته می‌ماند.';
const TRANSLATION = 'رضا Karimi: the pier is closed.';
const VALUE = 'رضا (Karimi)';
const QUOTE = 'Portside اسکله بسته است';

const analysis = (language: string, text: string): AnalysisView => ({
  id: 'ana_1', selectionId: 'sel_1', runId: 'run_1', createdAt: '2026-01-02T10:00:00.000Z', status: 'finished', question: 'What about the pier?',
  posts: 1, postsRead: 1, findings: 1, unverified: 0, corrected: 0, postsWithFindings: 1, madeFrom: null, origins: undefined, excluded: 0, excludedSince: 0,
  projectId: 'pro_1', projectName: 'Harbour', collectionId: 'col_1', selectionName: null,
  columns: [{ name: 'Who', description: '', type: 'text', values: [] }],
  language, reader: 'test/reader', parts: [{ number: 1, posts: 1, state: 'read', error: null }], reconciler: 'test/reconciler',
  costUsd: 0.01, reading: { status: 'done', error: null },
  answer: {
    sections: [{ title: text, statements: [{ text, findings: [1], takenOut: 0 }] }],
    groups: [{ text, findings: [1, 2], channels: 1, forwards: 0, copying: 0, texts: 1 }],
    names: [], model: 'test/reconciler', writtenAt: '2026-01-02T10:05:00.000Z', costUsd: 0.01,
  },
});
const finding: FindingView = {
  id: 1, number: 1, part: 1, excluded: false, excludedReason: null, channelId: '5', postId: 7, quote: QUOTE, readerQuote: null, quoteStart: 0, quoteEnd: 5,
  translation: TRANSLATION, verified: true, reason: null, values: [{ value: VALUE }], dayMarks: undefined, origins: undefined, channel: 'Harbour news', date: 1_760_000_000, url: 'https://t.me/harbour/7',
};

/** The direction of each element that holds this text and nothing else first. */
const directions = (html: string, text: string): string[] =>
  [...html.matchAll(new RegExp(`<(?:h1|h2|h3|p|div|span|bdi|li|a)\\b[^>]*?(?: dir="(\\w+)")?[^>]*>(?:<bdi>)?${text.replace(/[()]/g, '\\$&')}`, 'g'))].map((m) => m[1] ?? 'none');

describe('the page of an answer', () => {
  const page = (language: string, text: string) => renderToStaticMarkup(<AnalysisBody analysis={analysis(language, text)} findings={[finding]} />);

  it('puts an English statement that begins with a Persian name left to right, in titles, statements and groups', () => {
    const html = page('English', PERSIAN_NAME_FIRST);
    // The title, the statement and the group.
    expect(directions(html, PERSIAN_NAME_FIRST)).toEqual(['ltr', 'ltr', 'ltr']);
    expect(directions(html, TRANSLATION)).toContain('ltr');
    expect(directions(html, VALUE)).not.toContain('auto');
    expect(directions(html, VALUE)).toContain('ltr');
    // The post's own words keep their direction.
    expect(html).toMatch(new RegExp(`<blockquote dir="auto"[^>]*>${QUOTE}`));
  });

  it('puts a Persian or Arabic answer that begins with an English name right to left', () => {
    for (const language of ['Persian', 'The language of your question']) expect(directions(page(language, ENGLISH_NAME_FIRST), ENGLISH_NAME_FIRST)).toEqual(['rtl', 'rtl', 'rtl']);
    expect(directions(page('Arabic', 'Portside قالت إن الرصيف مغلق.'), 'Portside قالت إن الرصيف مغلق.')).toEqual(['rtl', 'rtl', 'rtl']);
  });
});

const doc = (text: string): DigestDoc => ({
  title: text, subtitle: text, summary: text, themes: [text],
  sections: [{ id: 'a', heading: text, blocks: [{ type: 'paragraph', text }, { type: 'bullets', items: [text] }, { type: 'callout', title: text, text }] }],
  notable: [],
});
const meta: DigestMeta = {
  projectName: 'Harbour', topicStatement: 'The pier.', windowFrom: 'a', windowTo: 'b', channelsCount: 1, postsConsidered: 1, postsInDigest: 1,
  models: { writer: 'w', filter: null, reader: 'r', jev: null }, costUsd: 0, generatedAt: 'g', depth: 1,
};
const digest = (text: string, language?: string) => renderDigestHtml({ doc: doc(text), meta, sources: new Map(), language });

describe('a digest in HTML', () => {
  it('writes a direction only where the page’s own would be wrong', () => {
    expect(digest(PERSIAN_NAME_FIRST, 'en')).not.toMatch(/ dir=/);
    expect(digest('The pier stays closed.')).not.toMatch(/ dir=/);
  });

  it('sets a text of another direction than the page apart', () => {
    // A Persian digest, so a page from the right, with one English paragraph in it.
    const persian = doc('Portside گزارش داد که اسکله بسته می‌ماند.');
    persian.sections[0]!.blocks = [{ type: 'paragraph', text: 'The pier stays closed, says Portside.' }];
    expect(renderDigestHtml({ doc: persian, meta, sources: new Map() })).toContain('<p dir="ltr">The pier stays closed');
  });
});

describe('the themes beside a digest', () => {
  it('stand each in its own direction', () => {
    const html = renderToStaticMarkup(<InlineList items={[PERSIAN_NAME_FIRST, ENGLISH_NAME_FIRST]} dirOf={modelTextDirection} />);
    expect(directions(html, PERSIAN_NAME_FIRST)).toEqual(['ltr']);
    expect(directions(html, ENGLISH_NAME_FIRST)).toEqual(['rtl']);
  });
});

describe('the stored page of a digest', () => {
  const PERSIAN = 'اسکله شمالی بسته می‌ماند.';
  const mixed = (main: string, other: string): DigestDoc => ({
    ...doc(main),
    themes: [main, other],
    sections: [{ id: 'a', heading: main, blocks: [{ type: 'paragraph', text: other }, { type: 'quote', text: other, original: QUOTE, start: 0, end: 5, postId: '5:7' }, { type: 'numbered', items: [main, other] }] }],
    notable: [{ postId: '5:7', why: other }],
  });
  const source = { url: 'https://t.me/harbour/7', channel: 'Harbour', username: 'harbour', date: 1_760_000_000, views: 3, text: QUOTE };
  const render = (d: DigestDoc, language?: string) => renderDigestHtml({ doc: d, meta, sources: new Map([['5:7', source]]), language });
  /** As it was stored before a text had a direction of its own. */
  const before = (html: string) => html.replace(/<(h1|h2|p|li|span)( class="(?:subtitle|callout-title|why)")? dir="\w+">(?!depth|\d|a →)/g, '<$1$2>').replace(/(Translation<\/p><blockquote) dir="\w+"/g, '$1 dir="auto"');

  it('is shown as one written today, and one written today as it is', () => {
    for (const html of [render(mixed('The pier stays closed.', PERSIAN)), render(mixed(PERSIAN, 'The pier stays closed.')), render(doc(PERSIAN_NAME_FIRST), 'en')]) {
      expect(withDirections(html)).toBe(html);
      expect(withDirections(before(html))).toBe(html);
    }
    const html = render(mixed('The pier stays closed.', PERSIAN));
    expect(before(html)).not.toBe(html);
    expect(html).toContain(`<span class="why" dir="rtl">${PERSIAN}`);
    expect(html).toContain(`<p class="quote-label">Translation</p><blockquote dir="rtl">${PERSIAN}`);
  });

  it('puts the texts of a Persian one from before pages ran from the right on their side', () => {
    const old = withDirections(before(render(doc(ENGLISH_NAME_FIRST))).replace(' dir="rtl"', ''));
    const written = [...old.matchAll(new RegExp(`<(?:h1|h2|p|li)([^>]*)>${ENGLISH_NAME_FIRST}`, 'g'))].map((m) => m[1]);
    expect(written).toHaveLength(9);
    expect(written.every((attributes) => attributes!.endsWith(' dir="rtl"'))).toBe(true);
  });
});

describe('a document that is exported', () => {
  const blocks: Block[] = [
    { h: 2, text: PERSIAN_NAME_FIRST, dir: 'ltr' },
    { p: [PERSIAN_NAME_FIRST], dir: 'ltr' },
    { list: [PERSIAN_NAME_FIRST], dirs: ['ltr'] },
    { p: ['Translation: ', { text: ENGLISH_NAME_FIRST, dir: 'rtl' }] },
  ];

  it('gives a model’s text its direction in HTML and leaves Markdown as it was', () => {
    const html = toHtml(blocks);
    expect(directions(html, PERSIAN_NAME_FIRST)).toEqual(['ltr', 'ltr', 'ltr']);
    expect(html).toContain(`<bdi dir="rtl">${ENGLISH_NAME_FIRST}</bdi>`);
    expect(toMarkdown(blocks)).toContain(`Translation: ${ENGLISH_NAME_FIRST}`);
  });
});
