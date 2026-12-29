import { createElement } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { builtinEnvironments } from 'vitest/environments';
import { commentsApp } from './helpers/commentsApp.js';
import { seedSelection } from './helpers/commentedSelection.js';
import { claudeStandIn } from './helpers/claudeStandIn.js';
import { stubEventSource } from './helpers/fakeEventSource.js';
import { unzip } from './helpers/unzip.js';
import { wholeApp } from './helpers/wholeApp.js';

/**
 * A result of the Claude subscription (#290): no page and no export shows the prefix that names the
 * source in a model's id (ADR 0013), and each says what was used.
 */

const ANSWER = JSON.stringify({
  findings: [1, 2, 3].map((post) => ({ post, quote: 'about the harbour', translation: 'T', values: {} })),
  items: [1, 2, 3].map((post) => ({ post, gist: 'The harbour.', topic: 'harbour', importance: 4 })),
  words: ['harbour'],
  groups: [],
  ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`p${i}`, true])),
  title: 'The harbour',
  summary: 'What was said about the harbour.',
  sections: [{ id: 'a', heading: 'A', blocks: [{ type: 'paragraph', text: 'The harbour.' }], title: 'A', statements: [{ text: 'The harbour.', findings: [1] }] }],
});

const ASKED = { question: 'What is said about the harbour?', columns: [] };

// The server reads its own files by URL, which `fs` refuses where it is that of the document.
const claude = claudeStandIn();
let t: Awaited<ReturnType<typeof commentsApp>>;
let project: string;
let collection: string;
let selection: string;
let analysis: string;
let digest: string;
let check: string;
let runs: string[];
/** The runs that asked a model: all but the seeded walk. */
let jobs: string[];
/** Runs that failed, whose log and page name the model. */
let cutOff: string;
let unknownModel: string[];
let db: typeof import('../src/server/db.js');
let removeDocument: ((global: unknown) => unknown) | undefined;
let App: typeof import('../src/client/App.js').App;
let mounted: typeof import('./helpers/mounted.js').mounted;

beforeAll(async () => {
  t = await commentsApp(wholeApp, { scopeCheck: { automatic: true } });
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  (await import('../src/server/appSettings.js')).switchChatModels(true);
  db = await import('../src/server/db.js');
  // The pages ask the app; everything else is OpenRouter, which answers for Jev and its lists.
  vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
    if (String(url).startsWith('/')) {
      const res = await t.app.inject({ method: (init?.method ?? 'GET') as 'GET', url: String(url), ...(init?.body ? { payload: String(init.body), headers: { 'content-type': 'application/json' } } : {}) });
      return new Response(res.body, { status: res.statusCode });
    }
    const reply = (body: unknown) => new Response(JSON.stringify(body));
    if (init?.method !== 'POST') return reply({ data: String(url).includes('decisions') ? [{ id: 'typesafe/jev-1.16', name: 'Jev', pricing: { prompt: '0.00000002', completion: '0' } }] : [] });
    const body = JSON.parse(String(init.body)) as { model: string; questions: Record<string, unknown> };
    return reply({ model: body.model, answers: Object.fromEntries(Object.keys(body.questions).map((q) => [q, { type: 'noul', noul: 0.5 }])), usage: { input_tokens: 10, output_tokens: 0, cost: 0.0001 } });
  });

  const posts = [1, 2, 3, 4, 5, 6].map((msgId) => ({ msgId, kept: msgId < 4, text: `Post ${msgId} is about the harbour.` }));
  ({ selectionId: selection } = await seedSelection(t.fake, [{ username: 'gull', tgId: '1', posts }]));
  // The seeded project has no language, which the app's own projects always have.
  db.getDb().prepare("UPDATE projects SET settings_json = json_set(settings_json, '$.language', 'auto')").run();
  claude.play({ answers: [{ fixture: 'haiku', text: ANSWER }] });
  for (const [route, body] of [['analyses', ASKED], ['digests', {}], ['trials', { ...ASKED, draw: 1 }]] as const) {
    const started = await t.json('POST', `/api/selections/${selection}/${route}`, body);
    expect(started.status, JSON.stringify(started.body)).toBe(202);
    const run = await t.ended(started.body.runId);
    expect(run.status, run.error).toBe('done');
  }
  await vi.waitFor(() => {
    expect(db.listRuns().filter((r) => r.status === 'running')).toEqual([]);
    expect(db.getDb().prepare('SELECT 1 FROM checks_of_runs WHERE check_id IS NULL AND why IS NULL').get()).toBeUndefined();
  }, { timeout: 20_000 });
  // Every answer breaks off, the writer's too; and a model that Claude Code doesn't know.
  const failed = async (fixture: string, route: string, body: object) => {
    claude.play({ answers: [{ fixture }] });
    const started = await t.json('POST', `/api/selections/${selection}/${route}`, body);
    expect(started.status, JSON.stringify(started.body)).toBe(202);
    expect((await t.ended(started.body.runId)).status).toBe('failed');
    return started.body.runId as string;
  };
  cutOff = await failed('cutoff', 'digests', {});
  unknownModel = [await failed('badmodel', 'trials', { ...ASKED, draw: 2 }), await failed('badmodel', 'digests', {})];
  const one = (sql: string) => (db.getDb().prepare(sql).get() as { id: string }).id;
  project = one('SELECT id FROM projects');
  collection = one('SELECT id FROM collections');
  analysis = one("SELECT id FROM analyses WHERE kind = 'question'");
  digest = one('SELECT id FROM digests');
  check = one('SELECT id FROM scope_checks');
  runs = db.listRuns().map((r) => r.id);
  jobs = db.listRuns().filter((r) => r.kind !== 'walk' && !unknownModel.includes(r.id)).map((r) => r.id);
  claude.remove();

  // The document comes only now: with it from the start, the server's own files would be read as a page's.
  const appFetch = globalThis.fetch;
  const nodeUrl = URL;
  ({ teardown: removeDocument } = await builtinEnvironments['happy-dom'].setup(globalThis, {}));
  vi.stubGlobal('fetch', appFetch);
  vi.stubGlobal('URL', nodeUrl);
  stubEventSource((source) => queueMicrotask(() => source.open(db.listEvents(source.runId))));
  ({ App } = await import('../src/client/App.js'));
  ({ mounted } = await import('./helpers/mounted.js'));
}, 60_000);
afterAll(async () => {
  removeDocument?.(globalThis);
  vi.unstubAllGlobals();
  await t.close();
});

/** A page as it stands once nothing more is loading, with its attributes, such as a title. */
async function shown(hash: string): Promise<string> {
  window.location.hash = hash;
  const page = await mounted(createElement(App));
  let before = '';
  await vi.waitFor(
    async () => {
      await page.act(() => new Promise((resolve) => setTimeout(resolve, 100)));
      const now = page.box.innerHTML;
      const still = now === before;
      before = now;
      expect(still && !now.includes('animate-spin')).toBe(true);
    },
    { timeout: 15_000, interval: 10 },
  );
  await page.leave();
  return before;
}

describe('a question with its check and a digest on the Claude subscription', () => {
  it('show no prefix on any page, and say what they used', async () => {
    const pages = [
      'projects', `project/${project}`, `collection/${collection}`, `selection/${selection}`, `analysis/${analysis}`,
      `digest/${digest}`, `scope-check/${check}`, 'library', 'prompts', 'settings', 'setup', `selection/${selection}/ask`, ...runs.map((id) => `run/${id}`),
    ];
    const html: Record<string, string> = {};
    for (const page of pages) html[page] = await shown(`#/${page}`);
    for (const [page, text] of Object.entries(html)) expect(text, page).not.toContain('claude-subscription/');
    for (const page of [`project/${project}`, `analysis/${analysis}`, `digest/${digest}`, `scope-check/${check}`, 'library', `collection/${collection}`, ...jobs.map((id) => `run/${id}`)]) {
      expect(html[page], page).toContain('tokens on your Claude subscription');
    }
    expect(html[`digest/${digest}`]).toContain('Claude Sonnet 5.5 on your Claude subscription');
    expect(html[`analysis/${analysis}`]).toContain('Claude Haiku 5.5 on your Claude subscription');
    expect(html[`run/${cutOff}`]).toMatch(/Its calls cost [\d,]+ tokens on your Claude subscription/);
    for (const id of unknownModel) expect(html[`run/${id}`]).toContain('found no model “Claude Haiku 5.5”');
  }, 120_000);

  it('show no prefix in any export, and say what they used', async () => {
    const files: Record<string, string> = {};
    for (const url of [`/api/analyses/${analysis}/export`, `/api/digests/${digest}/export`]) {
      const res = await t.app.inject({ url });
      expect(res.statusCode, url).toBe(200);
      for (const [name, content] of Object.entries(unzip(res.rawPayload))) files[`${url} ${name}`] = content;
    }
    files.html = (await t.app.inject({ url: `/api/digests/${digest}/html` })).body;
    for (const [name, content] of Object.entries(files)) expect(content, name).not.toContain('claude-subscription/');
    const all = Object.values(files).join('\n');
    expect(all).toContain('tokens on your Claude subscription');
    expect(all).toContain('Claude Sonnet 5.5 on your Claude subscription');
    // What took only the subscription doesn't read as free. A selection's Jev cost is Jev's, and may be nothing.
    for (const [name, content] of Object.entries(files)) expect(content, name).not.toMatch(/(>Cost<\/dt><dd[^>]*>|\bCost: |check cost )\$0\.00/);
    expect(files.html).toMatch(/<dt>Cost<\/dt><dd>[\d,]+ tokens on your Claude subscription</);
    expect(Object.entries(files).filter(([, content]) => content.includes('Method note')).map(([, content]) => content).join('\n')).toMatch(/Cost: [^\n]*tokens on your Claude subscription/);
  });
});
