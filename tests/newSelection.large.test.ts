import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { afterAll, describe, expect, it } from 'vitest';

/** The preview at 8,000 posts in 200 channels, on the server's answer as a whole (#85). */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-large-preview-'));
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  JSON.stringify({ storage: { dbPath: path.join(tmp, 'test.sqlite'), sessionPath: path.join(tmp, 'telegram.session') } }),
);

const db = await import('../src/server/db.js');
const { getConfig } = await import('../src/server/config.js');
const { planRun, snapshotsOf } = await import('../src/server/pipeline/runPlan.js');
const { buildApp } = await import('../src/server/api.js');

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

describe('the preview of 8,000 posts', () => {
  it('answers in under 150 ms', async () => {
    const id = selection();
    const app = buildApp();
    await app.ready();
    const cpu: number[] = [];
    const wall: number[] = [];
    for (let i = 0; i < 15; i++) {
      const before = process.cpuUsage();
      const start = performance.now();
      const res = await app.inject({ method: 'POST', url: `/api/selections/${id}/preview`, payload: { relevanceThreshold: 0.3 + i / 100 } });
      wall.push(performance.now() - start);
      const used = process.cpuUsage(before);
      cpu.push((used.user + used.system) / 1000);
      expect(res.statusCode).toBe(200);
      expect(res.json().preview.posts.total).toBe(POSTS);
    }
    await app.close();
    const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]!;
    console.log(`preview of ${POSTS} posts: median CPU ${median(cpu).toFixed(0)} ms, median ${median(wall).toFixed(0)} ms, fastest ${Math.min(...wall).toFixed(0)} ms`);
    // Judged by the processor time the answer takes: the wall time also measures what else runs on the machine.
    expect(median(cpu)).toBeLessThan(150);
  }, 60_000);

  it('answers a moved threshold in under 150 ms once other rules were applied', async () => {
    const id = selection();
    const app = buildApp();
    await app.ready();
    const prefilter = { minTextLength: 10 };
    const ask = (payload: object) => app.inject({ method: 'POST', url: `/api/selections/${id}/preview`, payload });
    const first = process.cpuUsage();
    expect((await ask({ prefilter })).statusCode).toBe(200);
    const cold = process.cpuUsage(first);
    const cpu: number[] = [];
    for (let i = 0; i < 15; i++) {
      const before = process.cpuUsage();
      expect((await ask({ prefilter, relevanceThreshold: 0.3 + i / 100 })).statusCode).toBe(200);
      const used = process.cpuUsage(before);
      cpu.push((used.user + used.system) / 1000);
    }
    await app.close();
    const median = [...cpu].sort((a, b) => a - b)[Math.floor(cpu.length / 2)]!;
    console.log(`other rules: first preview CPU ${((cold.user + cold.system) / 1000).toFixed(0)} ms, then median ${median.toFixed(0)} ms`);
    expect(median).toBeLessThan(150);
  }, 120_000);
});
