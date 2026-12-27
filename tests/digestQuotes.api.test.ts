import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { ChatOptions } from '../src/server/llm.js';
import type { Digest, DigestBlock, RunSummary } from '../src/shared/types.js';
import { channel, loadPipeline, setWorld, waitForRun, type Pipeline } from './fixtures/bubble.js';
import { appOf } from './helpers/appOf.js';

/** Every quote a digest shows is the post's own wording, or a labelled translation of it (#118). */

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let app: FastifyInstance;

beforeAll(async () => {
  ({ db, startRun, llm } = await loadPipeline());
  const { registerDigests } = await import('../src/server/analyses/digestRoutes.js');
  app = appOf(registerDigests);
});

const EN = 'The harbour authority said it will not raise container tariffs before April, and 4,500 workers keep their jobs.';
const OTHER = 'Grain exporters now face a revised schedule starting in March, ministry officials confirmed on Tuesday.';
const RU = 'Портовые власти повысят тарифы на контейнеры с марта, сообщили чиновники во вторник.';
const FA = 'مقامات بندر می‌گویند تعرفهٔ کانتینرها از ماه آینده بالا می‌رود و کارگران نگران هستند.';
const POSTS = [EN, OTHER, RU, FA];

interface Answered {
  blocks: unknown[];
  /** Whether a paragraph stands before them. */
  intro?: boolean;
  proofread?: (doc: any) => unknown;
  /** The posts the writer lists as worth opening. */
  notable?: { postId: string; why: string }[];
}

/** Runs a project whose writer quotes what `blocks` says; q0 to q3 are the four posts in order. */
async function digest({ blocks, intro = true, proofread, notable }: Answered, language = 'en') {
  setWorld({
    channels: { quotes: channel('61', 'quotes', 'Pier') },
    similar: {},
    posts: { quotes: POSTS.map((text, i) => ({ text, views: 1000 - i })) },
  });
  const project = db.createProject({
    name: 'Harbour',
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'Harbour rules', coverage: ['tariffs'] },
    seeds: [{ tgId: '61', username: 'quotes', title: 'Pier', participants: 1000 }],
    settings: { depth: 0, lookbackHours: 720, postsPerChannel: 500, maxChannelsTotal: 5, maxSimilarPerChannel: 5, language },
  });
  const fake = vi.mocked(llm.chat).getMockImplementation()!;
  const usage = { inputTokens: 1, outputTokens: 1, costUsd: 0 };
  vi.mocked(llm.chat).mockImplementation(async (opts: ChatOptions) => {
    if (opts.system?.startsWith('You are a proofreader') && proofread) {
      return { model: opts.model, usage, text: JSON.stringify(proofread(JSON.parse(opts.user))) };
    }
    if (!opts.system?.startsWith('You are the editor-in-chief')) return fake(opts);
    return {
      model: opts.model,
      usage,
      text: JSON.stringify({
        title: 'Harbour week',
        summary: 'What the harbour said this week.',
        sections: [{ id: 'a', heading: 'A', blocks: [...(intro ? [{ type: 'paragraph', text: 'Intro.' }] : []), ...blocks] }],
        notable,
      }),
    };
  });
  try {
    const done: RunSummary = await waitForRun(db, (await startRun(project.id)).runId);
    expect(done.status, done.error ?? '').toBe('done');
    const res = await app.inject({ method: 'GET', url: `/api/digests/${done.digestId}` });
    const stored = (res.json() as { digest: Digest }).digest;
    const quotes = stored.doc.sections.flatMap((s) => s.blocks).filter((b): b is Extract<DigestBlock, { type: 'quote' }> => b.type === 'quote');
    const log = db.listEvents(done.id).map((e) => e.message).filter((m) => m.startsWith('Quotes:'));
    return { digest: stored, quotes, log, html: stored.html, run: done };
  } finally {
    vi.mocked(llm.chat).mockImplementation(fake);
  }
}

const q = (original: string, postId: string | null = 'q0', translation?: string) => ({ type: 'quote', original, postId: postId ?? undefined, translation });

describe('quotes in a digest', () => {
  it('leaves out words nobody wrote, and counts them in the log', async () => {
    const { quotes, log, html } = await digest({ blocks: [q('words nobody wrote')] });
    expect(quotes).toEqual([]);
    expect(html).not.toContain('words nobody wrote');
    expect(log).toEqual(['Quotes: 0 kept after checking them against their posts, 1 left out: 1 not in the post.']);
  });

  it('shows the post’s wording for a changed comma and a letter in another form, with its place', async () => {
    const { quotes, log } = await digest({
      blocks: [q('it will not raise container tariffs before April and 4,500 workers keep'), q('مقامات بندر مي‌گويند تعرفه کانتینرها', 'q3')],
    }, 'fa');
    const [en, fa] = quotes;
    expect(en!.original ?? en!.text).toBe('it will not raise container tariffs before April, and 4,500 workers keep');
    expect(FA).toContain(fa!.text);
    expect(fa!.text).toBe(FA.slice(fa!.start, fa!.end));
    expect(log[0]).toContain('2 kept');
    expect(log[0]).toContain('2 with the post’s wording in place of the writer’s');
  });

  it.each([
    ['a lost word', 'it will raise container tariffs before April'],
    ['an added word', 'it will not ever raise container tariffs before April'],
    ['a changed word', 'it will not lower container tariffs before April'],
    ['a changed letter', 'it will not raise container tariffs before Aprils'],
    ['a changed number', 'and 4,600 workers keep their jobs'],
    ['another post’s words', 'Grain exporters now face a revised schedule'],
  ])('leaves out a quote with %s', async (_name, original) => {
    const { quotes, log } = await digest({ blocks: [q(original)] });
    expect(quotes).toEqual([]);
    expect(log[0]).toContain('1 not in the post');
  });

  it('leaves out a quote without an id or with an unknown one', async () => {
    const { quotes, log } = await digest({ blocks: [q(EN, null), q(EN, 'q99')] });
    expect(quotes).toEqual([]);
    expect(log[0]).toContain('2 naming no known post');
  });

  it.each([
    ['links a post worth opening', 'q0', true],
    ['leaves out a post worth opening that nobody knows', 'q99', false],
  ])('%s', async (_name, postId, linked) => {
    const { html } = await digest({ blocks: [], notable: [{ postId, why: 'The first word of it.' }] });
    expect(html.includes('href="https://t.me/quotes/1"')).toBe(linked);
    expect(html.includes('The first word of it.')).toBe(linked);
    // No heading without a post under it.
    expect(html.includes('<h2>Worth opening</h2>')).toBe(linked);
  });

  it('leaves out and counts a translation that came without the original', async () => {
    const { quotes, html, log } = await digest({ blocks: [{ type: 'quote', postId: 'q2', original: '', translation: 'Only a translation.' }] });
    expect(quotes).toEqual([]);
    expect(html).not.toContain('Only a translation.');
    expect(log[0]).toContain('1 left out: 1 not in the post');
  });

  it('stays whole when every section held nothing but quotes that are left out', async () => {
    const { digest: stored, html } = await digest({ blocks: [q('words nobody wrote')], intro: false });
    expect(stored.doc.sections).toEqual([]);
    expect(html).toContain('What the harbour said this week.');
  });

  it('shows a translation as one, with the original from the post one tap away', async () => {
    const translation = 'The port authorities will raise container tariffs from March.';
    const { quotes, html } = await digest({ blocks: [q('Портовые власти повысят тарифы на контейнеры с марта', 'q2', translation)] });
    expect(quotes).toEqual([
      { type: 'quote', postId: expect.any(String), text: translation, original: 'Портовые власти повысят тарифы на контейнеры с марта', language: 'Russian', start: 0, end: 'Портовые власти повысят тарифы на контейнеры с марта'.length },
    ]);
    expect(html).toContain('<p class="quote-label">Translation</p>');
    expect(html).toMatch(/<details><summary>Original in Russian<\/summary><p class="original" dir="auto">Портовые власти/);
  });

  it('shows the original with its language where no translation came', async () => {
    const { quotes, html } = await digest({ blocks: [q('Портовые власти повысят тарифы на контейнеры с марта', 'q2')] });
    expect(quotes[0]).toMatchObject({ text: 'Портовые власти повысят тарифы на контейнеры с марта', language: 'Russian' });
    expect(quotes[0]).not.toHaveProperty('original');
    expect(html).toContain('<p class="quote-label">Original in Russian</p>');
  });

  it('takes no translation for a quote in the digest’s own language', async () => {
    const { quotes, html } = await digest({ blocks: [q('it will not raise container tariffs before April', 'q0', 'It will not raise them.')] });
    expect(quotes[0]).toMatchObject({ text: 'it will not raise container tariffs before April' });
    expect(quotes[0]).not.toHaveProperty('original');
    expect(quotes[0]).not.toHaveProperty('language');
    expect(html).not.toContain('class="quote-label"');
  });

  it.each([
    ['is the original again', RU],
    ['is in another script than the digest', 'مقامات بندر تعرفه را بالا می‌برند'],
  ])('shows the original where the translation %s', async (_name, translation) => {
    const { quotes } = await digest({ blocks: [q(RU, 'q2', translation)] });
    expect(quotes[0]).not.toHaveProperty('original');
    expect(quotes[0]).toMatchObject({ language: 'Russian' });
  });

  it('labels a Persian translation in a Persian digest of an English quote, and not a Persian quote', async () => {
    const { quotes } = await digest({ blocks: [q('it will not raise container tariffs before April', 'q0', 'تعرفه‌ها پیش از آوریل بالا نمی‌رود'), q('کارگران نگران هستند', 'q3')] }, 'fa');
    expect(quotes[0]).toMatchObject({ original: 'it will not raise container tariffs before April', language: 'English' });
    expect(quotes[1]).toMatchObject({ text: 'کارگران نگران هستند' });
    expect(quotes[1]).not.toHaveProperty('language');
  });

  it('never lets the proofreading change an original or a quote in the digest’s language, and takes a corrected translation', async () => {
    const same = 'it will not raise container tariffs before April';
    const original = 'Портовые власти повысят тарифы на контейнеры с марта';
    const { quotes } = await digest({
      blocks: [q(same), q(original, 'q2', 'The port authorities will rais container tariffs from March.')],
      proofread: (doc) => {
        for (const block of doc.sections[0].blocks) {
          if (block.type !== 'quote') continue;
          expect(block).not.toHaveProperty('original');
          block.text = block.text.replace('rais ', 'raise ').replace('April', 'Apri1');
          block.original = 'Портовые власти повысят тарифы';
        }
        return doc;
      },
    });
    expect(quotes[0]!.text).toBe(same);
    expect(quotes[1]).toMatchObject({ text: 'The port authorities will raise container tariffs from March.', original });
  });

  it('says in the snapshot that the quotes were checked', async () => {
    const { run } = await digest({ blocks: [q(EN)] });
    expect(db.analysisSnapshot(db.analysisOfRun(run.id))).toMatchObject({ quotesChecked: { origin: 'recorded', recorded: true } });
  });
});

describe('how a checked quote is shown', () => {
  it('shows a post’s words as they are, with no inline syntax that would change them', async () => {
    const { renderDigestHtml } = await import('../src/server/pipeline/renderer.js');
    const doc = {
      title: 'T',
      subtitle: '',
      summary: 'S',
      themes: [],
      notable: [],
      sections: [{ id: 'a', heading: 'A', blocks: [{ type: 'quote' as const, text: '**all** <b> [x](https://e.com)\nnext', start: 0, end: 36 }] }],
    };
    const meta = { projectName: 'P', topicStatement: '', windowFrom: '', windowTo: '', channelsCount: 1, postsConsidered: 1, postsInDigest: 1, models: { writer: 'w', filter: null, jev: null }, costUsd: 0, generatedAt: '', depth: 0 };
    const html = renderDigestHtml({ doc, meta, sources: new Map() });
    // A link is shown in full, so a line may break inside it.
    expect(html).toContain('figure.quote blockquote { overflow-wrap: anywhere; }');
    expect(html).toContain('<blockquote dir="auto">**all** &lt;b&gt; [x](https://e.com)<br />next</blockquote>');
  });

  it('keeps a channel’s name in another direction from reordering the date beside it', async () => {
    const { renderDigestHtml } = await import('../src/server/pipeline/renderer.js');
    const doc = { title: 'T', subtitle: '', summary: 'S', themes: [], notable: [], sections: [{ id: 'a', heading: 'A', blocks: [{ type: 'quote' as const, text: 'words', postId: 'p', start: 0, end: 5 }] }] };
    const meta = { projectName: 'P', topicStatement: '', windowFrom: '', windowTo: '', channelsCount: 1, postsConsidered: 1, postsInDigest: 1, models: { writer: 'w', filter: null, jev: null }, costUsd: 0, generatedAt: '', depth: 0 };
    const sources = new Map([['p', { url: 'https://t.me/a/1', channel: 'خبر', username: null, date: 1_700_000_000, views: 1, text: 'words' }]]);
    expect(renderDigestHtml({ doc, meta, sources })).toContain('<bdi>خبر</bdi></a> · 2023-11-14');
  });
});
