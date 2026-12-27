import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { ChatOptions } from '../src/server/llm.js';
import type { Digest, DigestBlock, RunSummary } from '../src/shared/types.js';
import { DIGEST_TRANSLATION_NOTE } from '../src/shared/translationNote.js';
import { channel, loadPipeline, setWorld, waitForRun, type Pipeline } from './fixtures/bubble.js';
import { unzip } from './helpers/unzip.js';
import { appOf } from './helpers/appOf.js';

/** A digest leaves the app as one ZIP with its HTML, its Markdown and the method note (#115). */

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let app: FastifyInstance;

beforeAll(async () => {
  ({ db, startRun, llm } = await loadPipeline());
  const { registerAnalyses } = await import('../src/server/analyses/routes.js');
  const { registerDigests } = await import('../src/server/analyses/digestRoutes.js');
  const { registerExport } = await import('../src/server/export/routes.js');
  app = appOf(registerAnalyses, registerDigests, registerExport);
});

const EN = 'The harbour authority said it will not raise container tariffs before April, and 4,500 workers keep their jobs.';
const OTHER = 'Grain exporters now face a revised schedule starting in March, ministry officials confirmed on Tuesday.';
const RU = 'Портовые власти повысят тарифы на контейнеры с марта, сообщили чиновники во вторник.';
const FA = 'مقامات بندر می‌گویند تعرفهٔ کانتینرها از ماه آینده بالا می‌رود و کارگران نگران هستند.';
const POSTS = [EN, OTHER, RU, FA];

interface Answered {
  blocks: unknown[];
  notable?: unknown[];
  topicStatement?: string;
  channelTitle?: string;
  proofread?: (doc: any) => unknown;
}

/** Runs a project whose writer quotes what `blocks` says; q0 to q3 are the four posts in order. */
async function digest({ blocks, notable = [], topicStatement = 'Harbour rules', channelTitle = 'Pier', proofread }: Answered, language = 'en') {
  setWorld({
    channels: { quotes: channel('61', 'quotes', channelTitle) },
    similar: {},
    posts: { quotes: POSTS.map((text, i) => ({ text, views: 1000 - i })) },
  });
  const project = db.createProject({
    name: 'Harbour',
    brief: { description: 'd', answers: [], keywords: [], topicStatement, coverage: ['tariffs'] },
    seeds: [{ tgId: '61', username: 'quotes', title: channelTitle, participants: 1000 }],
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
        sections: [{ id: 'a', heading: 'A', blocks: [{ type: 'paragraph', text: 'Intro.' }, ...blocks] }],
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


const exportOf = async (id: string) => {
  const res = await app.inject({ method: 'GET', url: `/api/digests/${id}/export` });
  expect(res.statusCode, res.statusCode === 200 ? '' : res.body).toBe(200);
  return { res, files: unzip(res.rawPayload) };
};

describe('the export of a digest', () => {
  const RU_ORIGINAL = 'Портовые власти повысят тарифы на контейнеры с марта';
  let made: Awaited<ReturnType<typeof digest>>;
  let files: Record<string, string> = {};
  let stored: Digest;
  let disposition = '';
  beforeAll(async () => {
    made = await digest({
      blocks: [
        { type: 'paragraph', text: 'See <script>alert(1)</script> and **bold** [site](http://evil.example/x) http://evil.example/y' },
        q(RU_ORIGINAL, 'q2', 'The port authorities will raise container tariffs from March.'),
      ],
    });
    stored = db.listDigests()[0] ? db.getDigest(db.listDigests()[0]!.id)! : (undefined as never);
    const out = await exportOf(stored.id);
    files = out.files;
    disposition = out.res.headers['content-disposition'] as string;
  });

  it('holds the HTML, the Markdown and the method note, named from the project and the date', () => {
    expect(Object.keys(files).sort()).toEqual(['digest.html', 'digest.md', 'method.md']);
    expect(disposition).toBe(`attachment; filename="digestgram-harbour-${stored.createdAt.slice(0, 10)}.zip"`);
  });

  it('leaves the stored digest as it was', () => {
    expect(db.getDigest(stored.id)!.html).toBe(stored.html);
    expect(stored.html).toContain('fonts.googleapis.com');
  });

  it('loads nothing, links only to the posts and shows markup as text', () => {
    const html = files['digest.html']!;
    expect(html).not.toMatch(/<link|<script|<img|<[^>]*\ssrc=|url\(|@import/);
    const links = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]!);
    expect(links.filter((l) => !l.startsWith('#') && !/^https:\/\/t\.me\/quotes\/\d+$/.test(l))).toEqual([]);
    expect(links.some((l) => l.startsWith('https://t.me/'))).toBe(true);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('<details open>');
    const md = files['digest.md']!;
    expect(md).toContain('\\<script\\>');
    expect(md).not.toContain('](http://evil');
    expect(md).not.toMatch(/(^|[^\\]):\/\/evil/);
    expect(md).toContain('https://t.me/quotes/');
    // The words around bold ones keep their spaces.
    expect(md).toContain('and **bold** ');
  });

  it('shows a translated quote with its original, as the page does', () => {
    for (const name of ['digest.html', 'digest.md']) {
      expect(files[name]).toContain(RU_ORIGINAL);
      expect(files[name]).toContain('The port authorities will raise container tariffs from March');
      expect(files[name]).toContain('Translation');
      expect(files[name]).toContain('Original in Russian');
    }
  });

  it('carries the method note with the page’s numbers at the end of both', () => {
    const note = files['method.md']!.replaceAll('\\', '');
    expect(note).toContain(`posts read: ${stored.meta.postsConsidered}`);
    expect(note).toContain(`posts in digest: ${stored.meta.postsInDigest}`);
    expect(note).toContain('Harbour rules');
    expect(note).toContain('Every quote of this digest was checked against its post.');
    expect(note).toContain(DIGEST_TRANSLATION_NOTE);
    expect(note).not.toContain(process.cwd());
    expect(files['digest.md']!.endsWith(files['method.md']!)).toBe(true);
    expect(files['digest.html']!.indexOf('id="method-note"')).toBeGreaterThan(files['digest.html']!.indexOf('class="sources"'));
  });

  it('says of a digest from before the quote check that they weren’t checked, and of one without a selection what is unknown', async () => {
    const row = db.getDb().prepare('SELECT analysis_id FROM digests WHERE id = ?').get(stored.id) as { analysis_id: string };
    const snapshot = JSON.parse((db.getDb().prepare('SELECT snapshot FROM analyses WHERE id = ?').get(row.analysis_id) as { snapshot: string }).snapshot);
    delete snapshot.quotesChecked;
    db.getDb().prepare('UPDATE analyses SET snapshot = ? WHERE id = ?').run(JSON.stringify(snapshot), row.analysis_id);
    expect((await exportOf(stored.id)).files['method.md']!.replaceAll('\\', '')).toContain('weren’t checked against the posts');
    db.getDb().prepare('UPDATE digests SET analysis_id = NULL WHERE id = ?').run(stored.id);
    const { files: old } = await exportOf(stored.id);
    expect(old['method.md']!.replaceAll('\\', '')).toContain('unknown: nothing was kept about how this digest was made.');
    expect(old['digest.html']).toContain('https://t.me/');
  });
});

describe('the export of a digest with odd texts', () => {
  const DOLLARS = "Prices in US$ & 'A$' <b>";
  let stored: Digest;
  let files: Record<string, string> = {};
  beforeAll(async () => {
    const { run } = await digest({
      topicStatement: DOLLARS,
      channelTitle: DOLLARS,
      blocks: [
        { type: 'numbered', items: ['first step', 'second step'] },
        { type: 'paragraph', text: '**Read [the post](https://t.me/quotes/1) now** and [site](http://evil.example/x)' },
        q('Портовые власти повысят тарифы', 'q2', 'The port authorities will raise tariffs.'),
      ],
      notable: [{ postId: 'q0', why: 'Names \u202ethe date.' }],
    });
    stored = db.getDigest(run.digestId!)!;
    files = (await exportOf(stored.id)).files;
  });
  const HTML_DOLLARS = 'Prices in US$ &amp; &#39;A$&#39; &lt;b&gt;';

  it('keeps every sign of a name or topic, dollar signs too', () => {
    const html = files['digest.html']!;
    expect(html.match(/<\/article>/g)).toHaveLength(1);
    expect(html).toContain(`<dt>Topic</dt><dd dir="auto">${HTML_DOLLARS}</dd>`);
    expect(html).toContain(`><bdi>${HTML_DOLLARS}</bdi></a>`);
  });

  it('closes a direction mark, so that it can’t turn the date after it', () => {
    expect(files['digest.md']).toContain('Names \u202ethe date.\u202c · ');
  });

  it('gives no two places the same id', () => {
    const ids = [...files['digest.html']!.matchAll(/ id="([^"]*)"/g)].map((m) => m[1]!);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  });

  it('keeps numbers, links in bold and the address of a link that is taken off', () => {
    const md = files['digest.md']!;
    expect(md).toContain('1. first step\n2. second step');
    expect(md).toContain('**Read [the post](https://t.me/quotes/1) now**');
    expect(md).toContain('site (http\\://evil.example/x)');
    expect(files['digest.html']).toContain('site (http://evil.example/x)');
  });

  it('says before anything of the digest that not every post was read', async () => {
    const note = '3 of 4 posts weren’t read.';
    db.getDb().prepare("UPDATE digests SET meta_json = json_set(meta_json, '$.note', ?) WHERE id = ?").run(note, stored.id);
    const { files: partly } = await exportOf(stored.id);
    for (const name of ['digest.html', 'digest.md']) {
      expect(partly[name]!.indexOf(note)).toBeGreaterThan(0);
      expect(partly[name]!.indexOf(note)).toBeLessThan(partly[name]!.indexOf('What the harbour said this week.'));
    }
    expect(partly['method.md']).toContain(note);
  });

  it('keeps its texts and links, and claims nothing about the quotes, once its selection is gone', async () => {
    db.getDb().prepare('UPDATE digests SET analysis_id = NULL WHERE id = ?').run(stored.id);
    const { files: left } = await exportOf(stored.id);
    expect(left['digest.md']).toContain('Names \u202ethe date.');
    expect(left['digest.md']).toContain('[the post](https://t.me/quotes/1)');
    expect(left['method.md']).not.toContain('weren’t checked');
    expect(left['method.md']).toContain('unknown: nothing was kept about whether the quotes were checked');
  });
});

describe('the length of a digest in its export (#112)', () => {
  let selectionId: string;
  beforeAll(async () => {
    selectionId = (await digest({ blocks: [] })).run.selectionId!;
  });

  async function exported(length: string) {
    const res = await app.inject({ method: 'POST', url: `/api/selections/${selectionId}/digests`, payload: { length } });
    const done = await waitForRun(db, (res.json() as { runId: string }).runId);
    const { files } = await exportOf(done.digestId!);
    return { id: done.digestId!, files };
  }

  it.each([
    ['short', 'Short, about 300 words'],
    ['medium', 'Medium, about 900 words'],
    ['long', 'Long, about 2,500 words'],
  ])('is in the method note with the instructions, for a %s one', async (length, words) => {
    const { files } = await exported(length);
    const note = files['method.md']!.replaceAll('\\', '');
    expect(note).toContain(`Length: ${words}`);
    expect(note).toContain('Whose instructions to the writer: the app’s');
    expect(note).toContain('no hype, no filler');
    expect(files['digest.html']).toContain(words);
    // The head of the document names a short or a long one, as the stored HTML does.
    expect(files['digest.md']!.includes(`· ${length} digest`)).toBe(length !== 'medium');
  });

  it('is left unsaid for a digest from before the lengths', async () => {
    const { id } = await exported('medium');
    db.getDb()
      .prepare("UPDATE analyses SET snapshot = json_remove(snapshot, '$.length', '$.writerInstructions', '$.ownInstructions') WHERE id = (SELECT analysis_id FROM digests WHERE id = ?)")
      .run(id);
    const { files } = await exportOf(id);
    for (const text of Object.values(files)) {
      expect(text).not.toMatch(/Length\b.{0,3}:|instructions to the writer|Instructions to the writer|Medium|medium digest/);
    }
  });
});
