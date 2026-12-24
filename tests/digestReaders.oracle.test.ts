import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { ChatOptions } from '../src/server/llm.js';
import type { RunSummary } from '../src/shared/types.js';

/**
 * Completeness and the writer's budget at the model gateway, over generated selections of 5, 500 and
 * 5,000 posts (#105): every surviving post is in exactly one reader's request with its full text, the
 * writer gets the most important posts in full and stays within its budget.
 */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-oracle-'));
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
const BUDGET = 60_000;
fs.writeFileSync(
  process.env.CONFIG_PATH,
  JSON.stringify({
    storage: { dbPath: path.join(tmp, 'test.sqlite'), sessionPath: path.join(tmp, 'telegram.session') },
    llm: { filterModel: 'test/reader', writerModel: 'test/writer', proofread: false, writerMaxInputChars: BUDGET },
  }),
);
process.env.OPENROUTER_API_KEY = 'test-key';

const asked: ChatOptions[] = [];
/** The importance a reader gives the post whose text starts with this number. */
const importanceOf = (n: number) => 1 + (n % 5);
vi.mock('../src/server/llm.js', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  chat: vi.fn(async (opts: ChatOptions) => {
    asked.push(opts);
    const usage = { inputTokens: 1, outputTokens: 1, costUsd: 0 };
    if (opts.model === 'test/writer') {
      return { model: opts.model, usage, text: JSON.stringify({ title: 'Title', summary: 'A summary of it all.', sections: [{ id: 'a', heading: 'A', blocks: [{ type: 'paragraph', text: 'x' }] }] }) };
    }
    const { posts } = JSON.parse(opts.user) as { posts: { post: number; text: string }[] };
    return {
      model: opts.model,
      usage,
      text: JSON.stringify({ items: posts.map((p) => ({ post: p.post, gist: `gist of ${p.text.split(' ')[0]}`, topic: 't', importance: importanceOf(Number(p.text.split(' ')[0])) })) }),
    };
  }),
}));

const db = await import('../src/server/db.js');
const { startDigestJob } = await import('../src/server/analyses/job.js');

afterAll(() => {
  db.getDb().close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const CHANNELS = 9;

/** A selection of `n` surviving posts of mixed lengths and scripts, and some dropped ones. */
function selection(n: number): { selectionId: string; texts: string[] } {
  const project = db.createProject({
    name: `Oracle ${n}`,
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'Harbour news' },
    seeds: [],
    settings: { depth: 1, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 10, language: 'en' },
  });
  const runId = db.createRun(project.id, db.emptyStats());
  const collectionId = db.collectionOfRun(runId);
  const selectionId = db.selectionOfRun(runId);
  const scripts = ['harbour news ', 'порт новости ', 'بندر خبر ', 'ميناء خبر '];
  const texts: string[] = [];
  db.getDb().exec('BEGIN');
  for (let c = 0; c < CHANNELS; c++) {
    db.upsertChannel(collectionId, {
      tgId: `${c}`, username: `channel${c}`, title: `Channel ${c}`, about: null, participants: 100, depth: 0, discoveredVia: null,
      status: 'fetched', score: 0.5, reason: null, stats: db.emptyChannelStats(),
    });
  }
  const posts = Array.from({ length: n + 3 }, (_, i) => ({
    channelTgId: `${i % CHANNELS}`,
    msgId: i + 1,
    date: 1_770_000_000 - i,
    // A very long post here and there, which gets a part of its own.
    text: `${i} ${scripts[i % 4]!.repeat(i % 500 === 1 ? 4000 : 3 + (i % 40))}`.trim(),
    views: i % 7,
    forwards: 0,
    isForward: false,
    hasMedia: false,
    links: [],
  }));
  db.insertPosts(collectionId, posts);
  posts.forEach((post, i) => {
    const dropped = i >= n;
    db.setPrefilterVerdict(selectionId, post.channelTgId, post.msgId, dropped ? 'drop' : 'keep', dropped ? 'too_short' : null);
    if (dropped) return;
    texts.push(post.text);
    db.setJevVerdict(selectionId, post.channelTgId, post.msgId, { relevance: (i % 101) / 100, signal: (i % 67) / 66, kind: 'news', keep: true, reason: null });
  });
  db.getDb().exec('COMMIT');
  db.finishWalk(runId);
  db.updateRun(runId, { status: 'done', phase: 'done' });
  return { selectionId, texts };
}

async function digest(selectionId: string): Promise<RunSummary> {
  const started = startDigestJob(selectionId);
  if (!started.ok) throw new Error(started.error);
  for (;;) {
    const run = db.getRun(started.runId)!;
    if (run.status !== 'running') return run;
    await new Promise((r) => setTimeout(r, 20));
  }
}

const listOf = (user: string, heading: string) => {
  const at = user.indexOf(heading);
  if (at < 0) return { json: '', entries: [] as { text?: string; gist: string; importance: number }[] };
  const from = user.indexOf('[\n', at);
  const json = user.slice(from, user.indexOf('\n]', from) + 2);
  return { json, entries: JSON.parse(json) as { text?: string; gist: string; importance: number }[] };
};

describe.each([5, 500, 5000])('a digest of %i surviving posts', { timeout: 120_000 }, (n) => {
  it('puts every post into exactly one reader’s request and the most important into the writer’s, within budget', async () => {
    const { selectionId, texts } = selection(n);
    asked.length = 0;
    const before = process.cpuUsage();
    const run = await digest(selectionId);
    const { user: cpuUser, system } = process.cpuUsage(before);
    console.info(`[oracle] ${n} posts: ${((cpuUser + system) / 1e6).toFixed(2)} s processor time`);
    expect(run.status, run.error ?? '').toBe('done');

    const sent = asked.filter((o) => o.model === 'test/reader').flatMap((o) => (JSON.parse(o.user) as { posts: { text: string }[] }).posts.map((p) => p.text));
    expect(sent).toHaveLength(n);
    expect(sent.sort()).toEqual(texts.slice().sort());

    const writer = asked.find((o) => o.model === 'test/writer')!.user;
    const full = listOf(writer, n === 5 ? 'Posts (' : 'Posts in full (');
    const gists = listOf(writer, 'Further posts, as gists (');
    expect(full.json.length + gists.json.length).toBeLessThanOrEqual(BUDGET);
    if (n === 5) {
      expect(full.entries).toHaveLength(5);
      expect(gists.entries).toEqual([]);
      return;
    }
    // Posts in full are uncut and come in order of importance.
    const known = new Set(texts);
    expect(full.entries.every((e) => known.has(e.text!))).toBe(true);
    expect(run.stats.funnel).toMatchObject({ postsInFull: full.entries.length, postsAsGist: gists.entries.length });
    const importances = full.entries.map((e) => e.importance);
    expect(importances).toEqual(importances.slice().sort((a, b) => b - a));
    // A post that is given as a gist, or left out, though it is more important than one in full,
    // was too long for the room that was left of the share of the posts in full when its turn came.
    const cost = (entry: object) => JSON.stringify([entry], null, 1).length - 2;
    const inFull = new Set(full.entries.map((e) => e.text));
    const lowest = Math.min(...importances);
    const passedOver = texts.filter((t) => !inFull.has(t) && importanceOf(Number(t.split(' ')[0])) > lowest);
    for (const t of passedOver) {
      const importance = importanceOf(Number(t.split(' ')[0]));
      const before = full.entries.filter((e) => e.importance >= importance).reduce((sum, e) => sum + cost(e), 0);
      // The entry itself takes its text and at least 100 characters of frame.
      expect(before + t.length + 100).toBeGreaterThan(BUDGET * 0.75 - 1000);
    }
    expect(full.json.length).toBeGreaterThan(BUDGET * 0.7);
    expect(full.json.length).toBeLessThanOrEqual(BUDGET * 0.75);
  });
});
