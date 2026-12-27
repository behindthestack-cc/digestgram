import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { channel, loadPipeline, setWorld, waitForRun, type Pipeline, type World } from './fixtures/bubble.js';
import type { JevVerdict, PostRecord } from '../src/shared/types.js';
import type { SelectionPostRow } from '../src/server/db.js';
import type { SelectionSnapshot } from '../src/server/snapshot.js';
import type { SelectionPreview } from '../src/shared/newSelection.js';
import { appOf } from './helpers/appOf.js';

/** A new selection with other prefilter rules (#91). Jev is asked only about posts it hasn't answered. */

const SHORT = 'Quay closed until noon.'; // 19 letters, under the usual 40
const long = (subject: string) => `The harbour authority decided on Tuesday that ${subject} will change from the first of March.`;
const world: World = {
  channels: { alpha: channel('1', 'alpha', 'Alpha'), beta: channel('2', 'beta', 'Beta') },
  similar: { alpha: [], beta: [] },
  posts: {
    alpha: [
      { text: long('the tariff of the eastern quay'), views: 900 },
      { text: long('the dredging plan of the basin'), views: 300 },
      { text: SHORT, views: 100 },
      { text: 'Bridge open.', views: 100 },
      { text: `Sponsored: ${long('the price of a berth')}`, views: 100 },
    ],
    beta: [
      { text: long('the tariff of the eastern quay'), views: 50 },
      { text: long('the ferry timetable for the islands'), views: 20 },
    ],
  },
};

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let app: FastifyInstance;
let source: string;

beforeAll(async () => {
  ({ db, startRun, llm } = await loadPipeline());
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  const { registerSelections } = await import('../src/server/selections/routes.js');
  const { getConfig } = await import('../src/server/config.js');
  app = appOf(registerNewSelection, registerSelections);
  const secrets = await import('../src/server/secrets.js');
  secrets.setSecret('llm.apiKey', 'sk-invented');
  getConfig().prefilter.adPatterns = ['(?i)sponsored'];
  setWorld(world);
  const project = db.createProject({
    name: 'Harbours',
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'Harbour news', exclusions: [] },
    seeds: Object.values(world.channels).map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings: { depth: 0, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
  });
  const { runId } = await startRun(project.id);
  await waitForRun(db, runId);
  source = db.selectionOfRun(runId);
});

const call = async <T>(method: 'GET' | 'POST', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T };
};
const rules = (prefilter: object) => ({ prefilter });
const preview = async (body: object = {}, from = source) =>
  (await call<{ preview: SelectionPreview }>('POST', `/api/selections/${from}/preview`, body)).body.preview;

/** The texts Jev was asked about since `before`. */
const asked = (before: number) =>
  vi
    .mocked(llm.decide)
    .mock.calls.slice(before)
    .flatMap(([opts]) => (opts.state as { posts: { text: string }[] }).posts.map((p) => p.text))
    .sort();

async function make(body: object, from = source) {
  const before = vi.mocked(llm.decide).mock.calls.length;
  const res = await call<{ runId: string; selectionId: string }>('POST', `/api/selections/${from}/selections`, body);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  await waitForRun(db, res.body.runId);
  return { id: res.body.selectionId, asked: asked(before) };
}

/** A finished copy of the walk's selection with another snapshot or other answers. */
function copyOfSource(change: { snapshot?: (s: SelectionSnapshot) => void; answer?: (post: SelectionPostRow, at: number) => JevVerdict | null }): string {
  const { projectId, collectionId } = db.selectionRecord(source)!;
  const snapshot = structuredClone(db.selectionSnapshot(source)!);
  change.snapshot?.(snapshot);
  const { runId, selectionId } = db.createSelectionRun({ projectId, collectionId, stats: db.emptyStats(), snapshot, name: 'Copy', fromSelectionId: source });
  let passed = 0;
  const answer = (post: SelectionPostRow) => (post.prefilter === 'keep' && change.answer ? change.answer(post, passed++) : post.jev);
  db.insertSelectionPosts(selectionId, db.selectionPostRows(source).map((post) => ({ ...post, verdict: answer(post) })));
  db.finishSelection(selectionId);
  db.updateRun(runId, { status: 'done', phase: 'done' });
  return selectionId;
}

const stored = (id: string) =>
  db
    .listPosts(id)
    .map((p: PostRecord) => `${p.channelTgId} ${p.text} ${p.prefilter} ${p.prefilterReason} ${p.jev?.keep ?? null}`)
    .sort();

describe('the form', () => {
  it('starts with the rules of the selection it starts from', async () => {
    const p = await preview();
    expect(p.settings.prefilter).toMatchObject({ minTextLength: 40, adPatterns: ['(?i)sponsored'], nearDuplicateThreshold: 0.78 });
    expect(p.ruleOrigins.minTextLength).toBe('recorded');
    expect(p.rules).toBeNull();
    expect(p.ask).toBeNull();
  });
});

describe('loosening a rule', () => {
  it('shows what it lets in, by the rule that dropped it, and asks Jev exactly for that', async () => {
    const before = vi.mocked(llm.decide).mock.calls.length;
    const p = await preview(rules({ minTextLength: 10 }));
    expect(vi.mocked(llm.decide).mock.calls.length).toBe(before);
    expect(p.rules).toMatchObject({ letIn: [{ reason: 'too_short', count: 2 }], dropped: [], wouldAsk: 2 });
    expect(p.rules!.letIn[0]!.examples.map((e) => e.text).sort()).toEqual(['Bridge open.', SHORT]);
    expect(p.ask!.posts).toBe(2);

    const made = await make(rules({ minTextLength: 10 }));
    expect(made.asked).toEqual(['Bridge open.', SHORT]);
    expect(db.listPosts(made.id).filter((x) => x.jev?.keep)).toHaveLength(p.posts.kept + 2);
  });

  it('asks only for the posts without an answer anywhere in the collection', async () => {
    const wide = await make(rules({ minTextLength: 10 }));
    const narrow = await make(rules({ minTextLength: 50 }), wide.id);
    expect(narrow.asked).toEqual([]);
    const again = await make(rules({ minTextLength: 10 }), narrow.id);
    expect(again.asked).toEqual([]);
    expect(stored(again.id)).toEqual(stored(wide.id));
  });

  it('lets in adverts when their pattern is switched off', async () => {
    const made = await make(rules({ dropAdPatterns: false }));
    expect(made.asked).toEqual([`Sponsored: ${long('the price of a berth')}`]);
  });
});

describe('tightening a rule', () => {
  it('asks for nothing and says by which rule posts go', async () => {
    const p = await preview(rules({ minViews: 200 }));
    expect(p.rules!.wouldAsk).toBe(0);
    expect(p.rules!.dropped.map((d) => [d.reason, d.count])).toEqual([['low_views', 1]]);
    const made = await make(rules({ minViews: 200 }));
    expect(made.asked).toEqual([]);
    expect(db.listPosts(made.id).find((x) => x.text === long('the ferry timetable for the islands'))!.prefilterReason).toBe('low_views');
  });

  it('keeps the verdicts of the walk when a rule is changed back', async () => {
    const made = await make(rules({ minTextLength: 40 }));
    expect(made.asked).toEqual([]);
    expect(stored(made.id)).toEqual(stored(source));
  });
});

describe('a source with posts that have no answer', () => {
  it('isn’t asked about them when only a rule changes, unless the user asks again', async () => {
    const failed: JevVerdict = { relevance: 0, signal: 0, kind: null, keep: false, reason: 'jev_error' };
    // One post that a cancelled walk never asked about, and one whose request failed.
    const half = copyOfSource({ answer: (post, at) => (at === 0 ? null : at === 1 ? failed : post.jev) });

    const tighter = await preview(rules({ minTextLength: 41 }), half);
    expect(tighter.ask).toBeNull();
    expect(tighter.posts.withoutAnswer).toBe(2);
    const made = await make(rules({ minTextLength: 41 }), half);
    expect(made.asked).toEqual([]);
    expect(db.selectionRecord(made.id)!.status).toBe('incomplete');

    // The answers are in the walk's selection, so asking again takes them from there.
    const again = await preview({ ...rules({ minTextLength: 41 }), askAgain: true }, half);
    expect(again.ask).toMatchObject({ posts: 0 });
    expect(again.posts.withoutAnswer).toBe(0);
  });
});

describe('a source whose question nobody recorded', () => {
  const old = () =>
    copyOfSource({
      snapshot: (s) => {
        s.jev.maxCharsPerPost = { origin: 'unknown' };
        s.prefilter.minViews = { origin: 'unknown' };
        s.prefilter.simhashBits = { origin: 'reconstructed', reconstructed: 64, from: 'code' };
      },
    });

  it('asks nothing when a rule is tightened: its answers belong together, whatever was asked', async () => {
    const id = old();
    const p = await preview(rules({ minViews: 200 }), id);
    expect(p.ask).toBeNull();
    expect(p.rules).toMatchObject({ letIn: [], dropped: [{ reason: 'low_views', count: 1 }], wouldAsk: 0 });
    const made = await make(rules({ minViews: 200 }), id);
    expect(made.asked).toEqual([]);
    expect(db.listPosts(made.id).filter((x) => x.jev?.keep)).toHaveLength(p.posts.kept);
    const answers = (of: string) => new Map(db.selectionPostRows(of).filter((r) => r.prefilter === 'keep').map((r) => [r.postId, r.jev]));
    for (const [post, answer] of answers(made.id)) expect(answer).toEqual(answers(id).get(post));

    // What nobody recorded of the question stays unknown. The rules are the ones that were applied.
    const { jev, criteria, wording, prefilter, startedFrom } = db.selectionSnapshot(made.id)!;
    const was = db.selectionSnapshot(id)!;
    expect({ jev, criteria, wording }).toEqual({ jev: was.jev, criteria: was.criteria, wording: was.wording });
    expect(prefilter).toEqual({ ...was.prefilter, minViews: { origin: 'recorded', recorded: 200 } });
    expect(startedFrom).toEqual({ origin: 'recorded', recorded: id });
  });

  it('asks about every post that passes as soon as one of them is new, and says why', async () => {
    const id = old();
    const p = await preview(rules({ minTextLength: 10 }), id);
    // Another selection that recorded this very question may answer some of them (#88).
    expect(p.ask!.posts + p.ask!.reused).toBe(5);
    expect(p.rules!.letIn).toMatchObject([{ reason: 'too_short', count: 2 }]);
  });
});

describe('a source that was asked with other words', () => {
  it('has its answers taken over together, and never beside answers to today’s words', async () => {
    const id = copyOfSource({
      snapshot: (s) => {
        s.wording = { origin: 'recorded', recorded: 0 };
        s.criteria.topicStatement = { origin: 'recorded', recorded: 'Harbours, asked by nobody else' };
      },
    });
    expect((await preview(rules({ minViews: 200 }), id)).ask).toBeNull();
    // Two posts are new, and the other three have an answer to the old words only.
    expect((await preview(rules({ minTextLength: 10 }), id)).ask).toMatchObject({ posts: 5, reused: 0 });
  });
});

describe('tightening a rule that drops the first of two copies', () => {
  it('asks about the second one, which is no duplicate any more', async () => {
    const text = long('the fee for the pilot');
    setWorld({ ...world, posts: { alpha: [{ text, views: 60 }], beta: [{ text, views: 500 }] } });
    try {
      const { runId } = await startRun(db.listProjects()[0]!.id);
      await waitForRun(db, runId);
      const from = db.selectionOfRun(runId);
      const p = await preview(rules({ minViews: 100 }), from);
      expect(p.rules).toMatchObject({ letIn: [{ reason: 'duplicate', count: 1 }], dropped: [{ reason: 'low_views', count: 1 }], wouldAsk: 1 });
      expect((await make(rules({ minViews: 100 }), from)).asked).toEqual([text]);
    } finally {
      setWorld(world);
    }
  });
});

describe('the near-duplicate threshold', () => {
  it('is applied over the collection in the order of reading', async () => {
    const p = await preview(rules({ nearDuplicateThreshold: 0.3 }));
    expect(p.rules!.dropped.map((d) => d.reason)).toContain('near_duplicate');
  });
});

describe('the snapshot', () => {
  it('records the rules that were applied', async () => {
    const made = await make(rules({ minViews: 30 }));
    const { prefilter, startedFrom } = db.selectionSnapshot(made.id)!;
    expect(startedFrom).toEqual({ origin: 'recorded', recorded: source });
    expect(prefilter.minViews).toEqual({ origin: 'recorded', recorded: 30 });
    expect(prefilter.minTextLength).toEqual({ origin: 'recorded', recorded: 40 });
    expect(prefilter.simhashBits).toEqual({ origin: 'recorded', recorded: 64 });
  });
});

describe('advert patterns', () => {
  const start = (patterns: string[]) => call<{ error: string }>('POST', `/api/selections/${source}/selections`, rules({ adPatterns: patterns }));
  const check = (patterns: string[]) => call<{ error: string }>('POST', `/api/selections/${source}/preview`, rules({ adPatterns: patterns }));

  it('names a broken one with its line and its error', async () => {
    for (const res of [await check(['sponsored', '', '(unclosed']), await start(['sponsored', '', '(unclosed'])]) {
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/line 3.*Unterminated group/s);
    }
  });

  it('stops one that takes forever, and the server goes on answering', async () => {
    const slow = '(?:[a-z ]+)+#';
    const started = Date.now();
    for (const res of [await check(['sponsored', slow]), await start(['sponsored', slow])]) {
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/line 2.*too long/s);
    }
    expect(Date.now() - started).toBeLessThan(30_000);
    expect((await call('GET', `/api/selections/${source}`)).status).toBe(200);
  });
});

describe('rules that are the same in another spelling', () => {
  it('are no change: blank lines, the case of a language code, the order of the patterns', async () => {
    const same = await preview(rules({ adPatterns: ['', '(?i)sponsored', ' '], languages: [' ', ''] }));
    expect(same.rules).toBeNull();
    expect(same.differences).toEqual([]);
    const { parseSettings } = await import('../src/server/selections/requestedSettings.js');
    const base = { ...same.start, prefilter: { ...same.start.prefilter, languages: ['RU'] } };
    expect(parseSettings({ prefilter: { languages: ['RU'] } }, base)).toEqual({ ok: true, settings: base });
  });

  it('are taken as they are when a config has them: a long pattern, and a broken one that the walk skipped', async () => {
    const { parseSettings } = await import('../src/server/selections/requestedSettings.js');
    const { start } = await preview();
    const base = { ...start, prefilter: { ...start.prefilter, adPatterns: [`(${'boots|'.repeat(200)}boats)`, '(unclosed'] } };
    expect(parseSettings({ prefilter: base.prefilter }, base)).toEqual({ ok: true, settings: base });
  });
});

describe('a rule that today’s code can’t do', () => {
  it('is named, and the numbers that are applied are the ones it can', async () => {
    const { appliedRules } = await import('../src/server/selections/prefiltering.js');
    const snapshot = structuredClone(db.selectionSnapshot(source)!);
    snapshot.prefilter.simhashBits = { origin: 'recorded', recorded: 128 };
    snapshot.prefilter.linkOnlyMinLetters = { origin: 'recorded', recorded: 5 };
    const { rules: applied, notes } = appliedRules(snapshot, (await preview()).settings.prefilter);
    expect(applied).toMatchObject({ simhashBits: 64, linkOnlyMinLetters: 5 });
    expect(notes.join(' ')).toContain('128');
  });
});

describe('a collection for which Jev was switched off', () => {
  it('judges with other rules without asking, and keeps every post that passes', async () => {
    const { getConfig } = await import('../src/server/config.js');
    getConfig().jev.enabled = false;
    try {
      const { runId } = await startRun(db.listProjects()[0]!.id);
      await waitForRun(db, runId);
      const off = db.selectionOfRun(runId);
      const made = await make(rules({ minTextLength: 10 }), off);
      expect(made.asked).toEqual([]);
      const kept = db.listPosts(made.id).filter((x) => x.prefilter === 'keep');
      expect(kept.every((x) => x.jev?.keep)).toBe(true);
      expect(kept.map((x) => x.text)).toContain(SHORT);
      expect(db.selectionSnapshot(made.id)!.jev.enabled).toEqual({ origin: 'recorded', recorded: false });

      // Nor does tightening ask, now that Jev is on: no post is new, and the ones that stay were kept unasked.
      getConfig().jev.enabled = true;
      const p = await preview(rules({ minViews: 200 }), off);
      expect(p.ask).toBeNull();
      expect(p.differences).toEqual(['Fewest views 200 (was 0)']);
      expect(p.madeName).toBe('Prefilter: 200 views');
      const tighter = await make(rules({ minViews: 200 }), off);
      expect(tighter.asked).toEqual([]);
      expect(db.listPosts(tighter.id).filter((x) => x.jev?.keep)).toHaveLength(p.posts.kept);
      expect(db.selectionSnapshot(tighter.id)!.jev.enabled).toEqual({ origin: 'recorded', recorded: false });
      expect(db.selectionSnapshot(tighter.id)!.prefilter.minViews).toEqual({ origin: 'recorded', recorded: 200 });
    } finally {
      getConfig().jev.enabled = true;
    }
  });
});
