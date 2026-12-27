import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from './fixtures/bubble.js';
import { staged } from './fixtures/staged.js';
import type { AnalysisView, FindingView } from '../src/shared/questions.js';
import type { SelectionDetail } from '../src/shared/collections.js';
import { countSentence, unverifiedSentence } from '../src/shared/analysisWords.js';
import { FINDINGS_TRANSLATION_NOTE } from '../src/shared/translationNote.js';
import { formatNumber, formatUsd } from '../src/shared/format.js';
import { parseCsv, unmarked } from './helpers/parseCsv.js';
import { unzip } from './helpers/unzip.js';
import { wholeWords } from './helpers/wholeWords.js';
import { appOf, noCheck } from './helpers/appOf.js';

/** Every result leaves the app as one ZIP that says how it was made (#115), through the HTTP API. */

fs.writeFileSync(
  process.env.CONFIG_PATH!,
  patchedConfig([
    ["readerModel: ''", 'readerModel: test/reader'],
    ["reconcilerModel: ''", 'reconcilerModel: test/reconciler'],
    ['partChars: 12000', 'partChars: 900'],
  ]),
);

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let app: FastifyInstance;

const usage = { inputTokens: 1000, outputTokens: 300, costUsd: 0.001 };
type Asked = Record<string, any>;
const bodyOf = (user: string): Asked => JSON.parse(user.split('\n\nYour previous answer was rejected')[0]!);

let reader: (req: Asked) => unknown;
let reconciler: (req: Asked) => unknown;
let readerCalls: Asked[] = [];
let reconcilerCalls: Asked[] = [];

const goodReader = (req: Asked) => ({
  findings: req.posts.map((p: Asked) => ({ post: p.post, quote: wholeWords(p.text, 0, 20), translation: `tr ${p.post}`, values: { Side: 'for', Who: 'council' } })),
});
const goodReconciler = (req: Asked) => ({
  sections: [{ title: 'Positions', statements: [{ text: 'They are for it.', findings: req.findings.map((f: Asked) => f.finding) }] }],
  groups: [],
  names: [],
});

const words = (seed: number) => Array.from({ length: 14 }, (_, i) => createHash('sha256').update(`${seed}.${i}`).digest('hex').slice(0, 6)).join(' ');
const posts = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ text: `Statement: ${words(from + i)}`, views: 1000 }));
const world: World = {
  channels: { alpha: channel('1', 'alpha', 'Alpha'), beta: channel('2', 'beta', 'Beta') },
  similar: { alpha: ['beta'], beta: [] },
  posts: { alpha: posts(0, 14), beta: posts(100, 9) },
};

beforeAll(async () => {
  ({ db, llm, startRun } = await loadPipeline());
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerFindings } = await import('../src/server/questions/findingRoutes.js');
  const { registerFollowUp } = await import('../src/server/questions/toSelectionRoutes.js');
  const { registerExport } = await import('../src/server/export/routes.js');
  const { registerSelections } = await import('../src/server/selections/routes.js');
  app = appOf(registerQuestions(noCheck), registerFindings, registerFollowUp, registerExport, registerSelections);
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  setWorld(world);
  const fallback = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    const answer = opts.model === 'test/reader' ? reader : opts.model === 'test/reconciler' ? (req: Asked) => staged(req, reconciler) : null;
    if (!answer) return fallback(opts);
    const req = bodyOf(opts.user);
    (answer === reader ? readerCalls : reconcilerCalls).push(req);
    const given = await answer(req);
    return { model: opts.model, usage, text: typeof given === 'string' ? given : JSON.stringify(given) };
  });
});

beforeEach(() => {
  reader = goodReader;
  reconciler = goodReconciler;
  readerCalls = [];
  reconcilerCalls = [];
});

const call = async <T>(method: 'GET' | 'POST', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T };
};

let count = 0;
let selectionId = '';
let projectId = '';
beforeAll(async () => {
  const project = db.createProject({
    name: `Harbour ${++count}`,
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'harbour life', coverage: ['walls'], sections: ['What happened'], sourceNote: '', filterRules: [] },
    seeds: [world.channels.alpha!].map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings: { depth: 2, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
  });
  projectId = project.id;
});
beforeAll(async () => {
  const run = await waitForRun(db, (await startRun(projectId)).runId);
  selectionId = run.selectionId!;
});

const COLUMNS = [
  { name: 'Side', description: 'for or against', type: 'list', values: ['for', 'against'] },
  { name: 'Who', description: 'who says it', type: 'text' },
];

async function start(request: object = { question: 'Who is for the wall?', columns: COLUMNS }) {
  const res = await call<{ runId: string; analysisId: string; error?: string }>('POST', `/api/selections/${selectionId}/analyses`, request);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return res.body;
}
async function ask(request?: object) {
  const res = await start(request);
  return { ...res, run: await waitForRun(db, res.runId) };
}

const exportOf = async (url: string) => {
  const res = await app.inject({ method: 'GET', url });
  expect(res.statusCode, res.statusCode === 200 ? '' : res.body).toBe(200);
  return { res, files: unzip(res.rawPayload), zip: res.rawPayload };
};
const get = async <T>(url: string) => (await app.inject({ method: 'GET', url })).json() as T;
const viewOf = async (id: string) => (await get<{ analysis: AnalysisView }>(`/api/analyses/${id}`)).analysis;
const findingsOfApi = async (id: string) => (await get<{ findings: FindingView[] }>(`/api/analyses/${id}/findings`)).findings;
const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload });

/** Texts that would do harm in a spreadsheet, a page or a Markdown file if they were taken for more than text. */
const NASTY = '=HYPERLINK("http://evil.example","x") <script>alert(1)</script> [click](http://evil.example) **bold** <img src=x>';
const RTL = 'دیوار باید ساخته شود، "همین امسال"\nو نه دیرتر';
const nasty = (req: Asked) => ({
  findings: req.posts.map((p: Asked) => ({
    post: p.post,
    quote: p.post % 3 === 0 ? '=1+1 never said by anyone' : wholeWords(p.text, 0, 20),
    translation: p.post === 1 ? NASTY : p.post === 2 ? RTL : `-tr ${p.post}`,
    values: { Side: p.post === 2 ? '+maybe' : 'for', Who: p.post === 1 ? '@council' : '-5' },
  })),
});

const columnsOfCsv = ['number', 'quote', 'translation', 'Side', 'Who', 'channel', 'date (UTC)', 'link', 'verified', 'why not verified', 'wording corrected', 'what the reader wrote', 'excluded', 'why excluded', 'said, not in the list', 'same as'];

describe('the export of an analysis', () => {
  let id = '';
  let files: Record<string, string> = {};
  let view: AnalysisView;
  let findings: FindingView[] = [];
  beforeAll(async () => {
    reader = nasty;
    reconciler = (req) => ({
      sections: [{ title: '<b>Positions</b>', statements: [{ text: 'They are <img src=x onerror=1> [here](http://evil.example).', findings: req.findings.map((f: Asked) => f.finding) }] }],
      groups: [],
      names: [],
    });
    ({ analysisId: id } = await ask());
    await post(`/api/analyses/${id}/findings/exclude`, { numbers: [2], reason: '=not about the wall' });
    view = await viewOf(id);
    findings = await findingsOfApi(id);
    ({ files } = await exportOf(`/api/analyses/${id}/export`));
  });

  it('is a ZIP named from the question and the date, with the same bytes every time', async () => {
    const first = await exportOf(`/api/analyses/${id}/export`);
    const second = await exportOf(`/api/analyses/${id}/export`);
    expect(Object.keys(first.files).sort()).toEqual(['answer.html', 'answer.md', 'findings.csv', 'method.md']);
    expect(first.res.headers['content-type']).toBe('application/zip');
    expect(first.res.headers['content-disposition']).toBe(`attachment; filename="digestgram-who-is-for-the-wall-${view.createdAt.slice(0, 10)}.zip"`);
    expect(first.zip.equals(second.zip)).toBe(true);
  });

  it('has every finding in the CSV, read back by a parser, under the columns of the page', async () => {
    const [header, ...rows] = parseCsv(files['findings.csv']!);
    expect(files['findings.csv']!.startsWith('\ufeff')).toBe(true);
    expect(header).toEqual(columnsOfCsv);
    expect(rows).toHaveLength(findings.length);
    rows.forEach((row, i) => {
      const f = findings[i]!;
      const cells = row.map(unmarked);
      expect(cells.slice(0, 8)).toEqual([
        String(f.number), f.quote, f.translation, f.values[0]!.value, f.values[1]!.value,
        f.channel ?? '', f.date === null ? '' : new Date(f.date * 1000).toISOString().replace('.000Z', 'Z'), f.url ?? '',
      ]);
      expect(cells.slice(8)).toEqual([
        f.verified ? 'yes' : 'no', f.verified ? '' : 'the quote isn’t in the post', 'no', '',
        f.excluded ? 'yes' : 'no', f.excludedReason ?? '', f.values[0]!.said ? `Side: ${f.values[0]!.said}` : '', '',
      ]);
    });
    // Cells that would start a formula don't.
    expect(rows.flat().filter((c) => /^\s*[=+@\t\r\n]|^-(?!\d+(\.\d+)?$)/.test(c))).toEqual([]);
    expect(findings.some((f) => !f.verified) && findings.some((f) => f.excluded) && findings.some((f) => f.values[0]!.said)).toBe(true);
  });

  it('says in both answer files, as the page does, how much of its findings the answer rests on', async () => {
    const kept = reconciler;
    reconciler = (req) => ({ sections: [{ title: '', statements: [{ text: 'One.', findings: [req.findings[0].finding] }] }], groups: [], names: [] });
    const { analysisId } = await ask();
    reconciler = kept;
    const { answer, findings: of } = await viewOf(analysisId);
    expect(answer!.from).toBeGreaterThan(1);
    expect(of).toBeGreaterThanOrEqual(answer!.from!);
    const made = (await exportOf(`/api/analyses/${analysisId}/export`)).files;
    for (const name of ['answer.md', 'answer.html']) expect(made[name]).toContain(`This answer rests on 1 of ${answer!.from} findings; the table has them all.`);
  });

  it('says in both answer files, as the page does, that not all findings could be compared', async () => {
    const { getConfig } = await import('../src/server/config.js');
    const room = getConfig().llm.writerMaxInputChars;
    getConfig().llm.writerMaxInputChars = 3000;
    const kept = reconciler;
    // Every request that groups is answered in another form, twice.
    reconciler = (req) => ('findings' in req && !('counts' in req) ? { nothing: true } : { sections: [{ title: '', statements: [{ text: 'One.', findings: [1] }] }], groups: [], names: [] });
    try {
      const { analysisId } = await ask();
      expect((await viewOf(analysisId)).answer).toMatchObject({ uncompared: true });
      const made = (await exportOf(`/api/analyses/${analysisId}/export`)).files;
      for (const name of ['answer.md', 'answer.html']) {
        expect(made[name]).toContain('Not all findings could be compared with each other, so the same statement or name may stand here twice.');
      }
    } finally {
      reconciler = kept;
      getConfig().llm.writerMaxInputChars = room;
    }
  });

  // "Write the answer" again after a failure; one request writes everything and puts wrong findings together.
  it('counts in the stored answer and in both answer files only what the check of a group confirmed', async () => {
    const kept = reconciler;
    reconciler = () => 'broken';
    const { analysisId } = await ask();
    reconciler = (req) =>
      'sets' in req
        ? // Of the three that were put together only the first two say the same.
          { sets: [{ set: 1, same: [req.sets[0].findings[1].finding] }] }
        : { sections: [{ title: '', statements: [{ text: 'One.', findings: [1] }] }], groups: [req.findings.slice(0, 3).map((f: Asked) => f.finding)], names: [] };
    try {
      const again = (await post(`/api/analyses/${analysisId}/answer`, {})).json() as { runId: string };
      const run = await waitForRun(db, again.runId);
      expect(run.status, run.error ?? '').toBe('done');
      const { answer } = await viewOf(analysisId);
      const together = answer!.groups.filter((g) => g.findings.length > 1);
      expect(together.map((g) => g.findings)).toEqual([[1, 2]]);
      expect(answer!.groups.find((g) => g.findings.includes(3))!.findings).toEqual([3]);
      expect(answer!.uncompared).toBeUndefined();
      const md = (await exportOf(`/api/analyses/${analysisId}/export`)).files['answer.md']!.replaceAll('\\', '');
      const list = md.split('Findings that say the same')[1]!.split('The findings it names')[0]!;
      expect(list.split('\n').filter((line) => line.startsWith('- '))).toHaveLength(1);
      expect(list).toContain('[1]');
      expect(list).toContain('[2]');
      expect(list).not.toContain('[3]');
    } finally {
      reconciler = kept;
    }
  });

  it('says in the method note what the pages say, with their numbers', async () => {
    const note = files['method.md']!.replaceAll('\\', '');
    const { selection } = await get<{ selection: SelectionDetail }>(`/api/selections/${view.selectionId}`);
    expect(note).toContain(countSentence(view));
    expect(note).toContain(unverifiedSentence(view.unverified));
    expect(note).toContain(`Posts read: ${formatNumber(selection.stages.read)}`);
    expect(note).toContain(`Kept: ${formatNumber(selection.stages.kept)}`);
    expect(note).toContain(`Cost: ${formatUsd(view.costUsd)}`);
    expect(note).toContain('Excluded by hand: 1 (#2)');
    expect(note).toContain('not about the wall');
    expect(note).toContain('test/reader');
    expect(note).toContain('test/reconciler');
    expect(note).toContain('Who is for the wall?');
    expect(note).toContain('for or against');
    expect(note).toContain('@alpha');
    expect(note.split(FINDINGS_TRANSLATION_NOTE)).toHaveLength(2);
    expect(note).toContain('apostrophe');
    expect(note).not.toContain('sk-or-');
    expect(note).not.toContain(process.cwd());
  });

  it('carries the method note at the end of both answer files', () => {
    for (const name of ['answer.md', 'answer.html']) {
      const text = files[name]!;
      expect(text.lastIndexOf('Method note')).toBeGreaterThan(text.indexOf('Positions'));
      expect(text.lastIndexOf('test/reader')).toBeGreaterThan(text.lastIndexOf('Method note'));
    }
  });

  it('shows markup from a post or a model as text, loads nothing and links only to the posts', () => {
    const html = files['answer.html']!;
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;img src=x onerror=1&gt;');
    expect(html).not.toMatch(/<script|<img|<link|<[^>]*\ssrc=|url\(|@import|<b>/);
    const links = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]!);
    expect(links.length).toBeGreaterThan(0);
    const posts = new Set(findings.map((f) => f.url));
    expect(links.filter((l) => !l.startsWith('#') && !posts.has(l))).toEqual([]);
    // A translation is a model’s text, and this one isn’t in the answer’s language (#162).
    expect(html).toMatch(/Translation: <bdi dir="rtl">دیوار/);
    const md = files['answer.md']!;
    expect(md).not.toMatch(/(^|[^\\])<(script|img)|(^|[^\\])\]\(http:\/\/evil/);
    expect(md).toContain('\\<script\\>');
    expect(md).not.toContain('](http://evil');
    expect(md).not.toMatch(/(^|[^\\]):\/\/evil/);
  });

  it('says that an analysis is incomplete and what wasn’t read, and takes any analysis, never a digest’s id', async () => {
    reader = () => 'broken';
    const run = await ask({ question: 'دیوار؟', columns: COLUMNS });
    const { files: broken, res } = await exportOf(`/api/analyses/${run.analysisId}/export`);
    expect(res.headers['content-disposition']).toContain('filename="digestgram-question-');
    expect(broken['method.md']).toMatch(/weren’t read|wasn’t read/);
    expect(broken['method.md']).toContain('incomplete');
    expect(broken['answer.md']).toContain('incomplete');
    expect(parseCsv(broken['findings.csv']!)).toHaveLength(1);
    expect((await app.inject({ method: 'GET', url: '/api/analyses/ana_nothing/export' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/digests/dig_nothing/export' })).statusCode).toBe(404);
  });

  it('says of a question on only the cited posts how many, and from which result', async () => {
    const { analysisId } = await ask();
    const res = await post(`/api/selections/${selectionId}/analyses`, { question: 'And the port?', columns: COLUMNS, only: { kind: 'analysis', id: analysisId } });
    const run = res.json() as { runId: string; analysisId: string };
    await waitForRun(db, run.runId);
    const v = await viewOf(run.analysisId);
    const note = (await exportOf(`/api/analyses/${run.analysisId}/export`)).files['method.md']!.replaceAll('\\', '');
    expect(note).toContain(`Asked of only ${v.only!.posts} posts, those cited by the result of “Who is for the wall?”.`);
    expect(note).toContain('All the cited posts were read.');
  });

  it('speaks of no Jev, criteria or thresholds for a selection chosen from findings', async () => {
    const source = await ask();
    const chosen = await post(`/api/analyses/${source.analysisId}/selection`, { filter: '' });
    const { selectionId: from } = chosen.json() as { selectionId: string };
    const res = await post(`/api/selections/${from}/analyses`, { question: 'Deeper?', columns: COLUMNS });
    const run = res.json() as { runId: string; analysisId: string };
    await waitForRun(db, run.runId);
    const note = (await exportOf(`/api/analyses/${run.analysisId}/export`)).files['method.md']!.replaceAll('\\', '');
    expect(note).toContain('of the question “Who is for the wall?”');
    expect(note).toContain('No model was asked; it cost nothing.');
    expect(note).toContain('Chosen from findings:');
    const selection = note.slice(note.indexOf('### The selection'), note.indexOf('### The collection'));
    expect(selection).not.toMatch(/Jev|threshold|Coverage|Filter rules|Dropped by|prefilter/i);
  });

  it('says in the note that the collection behind the selection is incomplete, also of one chosen from findings', async () => {
    const source = await ask();
    const { selectionId: from } = (await post(`/api/analyses/${source.analysisId}/selection`, { filter: '' })).json() as { selectionId: string };
    const { analysisId, runId } = (await post(`/api/selections/${from}/analyses`, { question: 'Deeper?', columns: COLUMNS })).json() as { runId: string; analysisId: string };
    await waitForRun(db, runId);
    // No function changes a finished collection, so the test writes the state that a cancelled walk leaves.
    const { getDb } = await import('../src/server/sqlite.js');
    const collectionId = (await viewOf(analysisId)).collectionId;
    const state = (status: string) => getDb().prepare('UPDATE collections SET status = ? WHERE id = ?').run(status, collectionId);
    state('incomplete');
    try {
      for (const id of [source.analysisId, analysisId]) {
        const note = (await exportOf(`/api/analyses/${id}/export`)).files['method.md']!.replaceAll('\\', '');
        expect(note.split('The collection is incomplete').length - 1).toBe(1);
      }
    } finally {
      state('finished');
    }
  });

  it('says that the findings were taken over where the answer was written again', async () => {
    const source = await ask();
    await post(`/api/analyses/${source.analysisId}/findings/exclude`, { numbers: [1] });
    const res = await post(`/api/analyses/${source.analysisId}/rewrite`, {});
    const run = res.json() as { runId: string; analysisId: string };
    await waitForRun(db, run.runId);
    const note = (await exportOf(`/api/analyses/${run.analysisId}/export`)).files['method.md']!;
    expect(note).toContain('The findings were taken over from the analysis of');
  });

  it('gives the spellings the answer takes for the same, as the table does', async () => {
    reader = (req) => ({
      findings: req.posts.map((p: Asked) => ({ post: p.post, quote: wholeWords(p.text, 0, 20), translation: 't', values: { Side: 'for', Who: p.post % 2 ? 'council' : 'the town council' } })),
    });
    reconciler = (req) => ({ ...goodReconciler(req), names: [{ column: 'Who', shownAs: 'council', values: ['council', 'the town council'] }] });
    const { analysisId } = await ask();
    expect((await viewOf(analysisId)).answer!.names).toHaveLength(1);
    const [header, ...rows] = parseCsv((await exportOf(`/api/analyses/${analysisId}/export`)).files['findings.csv']!);
    const same = header!.indexOf('same as');
    const who = header!.indexOf('Who');
    expect(rows.length).toBeGreaterThan(2);
    for (const row of rows) expect(row[same]).toBe(row[who] === 'council' ? '' : 'Who: council');
  });

  it('names no reconciler where no model was asked for the answer', async () => {
    reader = () => ({ findings: [] });
    const { analysisId } = await ask();
    const { files: none } = await exportOf(`/api/analyses/${analysisId}/export`);
    expect(reconcilerCalls).toHaveLength(0);
    expect(none['method.md']).not.toContain('test/reconciler');
    expect(none['method.md']).toContain('Answer written: no, there was nothing to write it from');
  });

  it('keeps control characters of a model from breaking a file, and a heading from taking a finding’s place', async () => {
    reader = (req) => ({
      findings: req.posts.map((p: Asked) => ({ post: p.post, quote: wholeWords(p.text, 0, 20), translation: 'a\u0000b\u001ac \ud800 d', values: { Side: 'for', Who: 'x\u0000y' } })),
    });
    reconciler = (req) => ({ sections: [{ title: 'Finding 1', statements: [{ text: 'They are for it.', findings: req.findings.map((f: Asked) => f.finding) }] }], groups: [], names: [] });
    const { analysisId } = await ask();
    const { files: odd } = await exportOf(`/api/analyses/${analysisId}/export`);
    for (const text of Object.values(odd)) expect(text).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);
    expect(odd['findings.csv']).toContain('a\ufffdb\ufffdc');
    // A heading of the answer can't take the place that the answer's numbers lead to.
    expect(odd['answer.html']!.match(/ id="finding-1"/g)).toHaveLength(1);
    expect(odd['answer.html']).toMatch(/ id="finding-1">Finding 1<\/h3>\s*<blockquote/);
  });
});
