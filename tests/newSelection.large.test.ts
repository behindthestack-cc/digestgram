import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { afterAll, describe, expect, it } from 'vitest';
import type { SelectionPreview } from '../src/shared/newSelection.js';
import { appOf } from './helpers/appOf.js';

/** The preview at 8,000 posts in 200 channels, on the server's answer as a whole (#85). */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-large-preview-'));
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  JSON.stringify({ storage: { dbPath: path.join(tmp, 'test.sqlite'), sessionPath: path.join(tmp, 'telegram.session') } }),
);

delete process.env.OPENROUTER_API_KEY;

const db = await import('../src/server/db.js');
const { getConfig } = await import('../src/server/config.js');
const { planRun, snapshotsOf } = await import('../src/server/pipeline/runPlan.js');
const { registerNewSelection } = await import('../src/server/api/newSelection.js');

afterAll(() => {
  db.getDb().close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const POSTS = 8000;
const CHANNELS = 200;

function selection(): string {
  const project = db.createProject({
    name: 'Large',
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'Harbour news', exclusions: [] },
    seeds: [],
    settings: { depth: 1, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 200, maxSimilarPerChannel: 10, language: 'en' },
  });
  const runId = db.createRun(project.id, db.emptyStats(), snapshotsOf(planRun(project, 720, getConfig(), Date.now())));
  const collectionId = db.collectionOfRun(runId);
  const selectionId = db.selectionOfRun(runId);
  const text = 'The harbour master reported that the winter timetable changes two weeks early this year. '.repeat(4);
  db.getDb().exec('BEGIN');
  for (let c = 0; c < CHANNELS; c++) {
    db.upsertChannel(collectionId, {
      tgId: `${c}`, username: `channel${c}`, title: `Channel ${c}`, about: null, participants: 100, depth: 0, discoveredVia: null,
      status: 'fetched', score: 0.5, reason: null, stats: db.emptyChannelStats(),
    });
    const posts = Array.from({ length: POSTS / CHANNELS }, (_, i) => ({
      channelTgId: `${c}`, msgId: i + 1, date: 1_770_000_000 - i, text: `${c}-${i} ${text}`, views: 10, forwards: 0, isForward: false,
      hasMedia: false, links: [],
    }));
    db.insertPosts(collectionId, posts);
    for (const post of posts) {
      const n = c * 40 + post.msgId;
      const drop = n % 5 === 0;
      db.setPrefilterVerdict(selectionId, post.channelTgId, post.msgId, drop ? 'drop' : 'keep', drop ? 'too_short' : null);
      if (drop) continue;
      const relevance = (n % 101) / 100;
      db.setJevVerdict(selectionId, post.channelTgId, post.msgId, {
        relevance, signal: (n % 67) / 66, kind: n % 11 === 0 ? 'promotion' : 'news', keep: relevance >= 0.55, reason: relevance >= 0.55 ? null : 'jev_off_topic',
      });
    }
  }
  db.getDb().exec('COMMIT');
  db.finishWalk(runId);
  db.updateRun(runId, { status: 'done', phase: 'done' });
  return selectionId;
}

/** The median processor time of 15 previews in ms: the wall time also measures what else runs on the machine. */
async function medianCpu(what: string, id: string, body: (i: number) => object, check: (preview: SelectionPreview) => void): Promise<number> {
  const app = appOf(registerNewSelection);
  await app.ready();
  const cpu: number[] = [];
  const wall: number[] = [];
  for (let i = 0; i < 15; i++) {
    const before = process.cpuUsage();
    const start = performance.now();
    const res = await app.inject({ method: 'POST', url: `/api/selections/${id}/preview`, payload: body(i) });
    wall.push(performance.now() - start);
    const used = process.cpuUsage(before);
    cpu.push((used.user + used.system) / 1000);
    expect(res.statusCode).toBe(200);
    check(res.json().preview);
  }
  await app.close();
  const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]!;
  console.log(`${what}: median CPU ${median(cpu).toFixed(0)} ms, median ${median(wall).toFixed(0)} ms, fastest ${Math.min(...wall).toFixed(0)} ms`);
  return median(cpu);
}

describe('the preview of 8,000 posts', () => {
  const id = selection();
  const asked = POSTS * 0.8;

  it('answers in under 150 ms when a threshold moves', { timeout: 60_000 }, async () => {
    const cpu = await medianCpu('a threshold', id, (i) => ({ relevanceThreshold: 0.3 + i / 100 }), (p) => expect(p.posts.total).toBe(POSTS));
    expect(cpu).toBeLessThan(150);
  });

  it('answers in under 400 ms when the criteria change, and when the answers are in one of twenty selections (#88)', { timeout: 120_000 }, async () => {
    const other = await medianCpu('other criteria', id, (i) => ({ criteria: { topicStatement: `Ferries ${i}` } }), (p) => expect(p.ask!.posts).toBe(asked));
    const { collectionId } = db.selectionRecord(id)!;
    const rows = db.selectionPostRows(id).map((r) => ({ ...r, verdict: r.jev }));
    for (let i = 0; i < 20; i++) {
      const snapshot = structuredClone(db.selectionSnapshot(id)!);
      snapshot.criteria.topicStatement = { origin: 'recorded', recorded: 'Tides' };
      const made = db.createSelection(collectionId, snapshot);
      db.insertSelectionPosts(made, rows);
      db.finishSelection(made);
    }
    const reused = await medianCpu('answers in twenty selections', id, () => ({ criteria: { topicStatement: 'Tides' } }), (p) => expect(p.ask).toMatchObject({ posts: 0, reused: asked }));
    expect(Math.max(other, reused)).toBeLessThan(400);
  });

  it('answers a moved threshold in under 150 ms once other rules were applied (#91)', { timeout: 120_000 }, async () => {
    const prefilter = { minTextLength: 10 };
    const cpu = await medianCpu('a threshold with other rules', id, (i) => ({ prefilter, relevanceThreshold: 0.3 + i / 100 }), (p) => expect(p.rules).not.toBeNull());
    expect(cpu).toBeLessThan(150);
  });
});
