import { spawn } from 'node:child_process';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadPipeline, type Pipeline } from './fixtures/bubble.js';
import { storedText } from './helpers/storedRows.js';
import type { ChannelRecord, DigestMeta, JevVerdict, LlmVerdict } from '../src/shared/types.js';

/** A finished collection or selection can't change, and an unfinished one is recognisable (#77). */

const jev: JevVerdict = { relevance: 0.9, signal: 0.8, kind: 'news', keep: true, reason: null };
const llm: LlmVerdict = { keep: true, gist: 'g', topic: 't', importance: 3 };
const post = (msgId: number) => ({
  channelTgId: '1', msgId, date: 2_000_000_000 - msgId, text: `post ${msgId}`, views: 1, forwards: 0,
  isForward: false, hasMedia: false, links: [],
});
const channel: ChannelRecord = {
  tgId: '1', username: 'one', title: 'One', about: null, participants: null, depth: 0, discoveredVia: null,
  status: 'fetched', score: null, reason: null,
  stats: { postsFetched: 0, postsAfterPrefilter: 0, postsAfterJev: 0, meanRelevance: 0, meanSignal: 0, keptRatio: 0 },
};

describe('finished parts', () => {
  let db: Pipeline['db'];
  let projectId: string;

  beforeAll(async () => {
    ({ db } = await loadPipeline());
    projectId = db.createProject({
      name: 'Tide pools',
      brief: { description: 'd', answers: [], keywords: [], topicStatement: 't', exclusions: [] },
      seeds: [],
      settings: { depth: 1, lookbackHours: 24, postsPerChannel: 10, maxChannelsTotal: 10, maxSimilarPerChannel: 5, language: 'en' },
    }).id;
  });

  /** A run whose walk has read two posts and judged them as far as `judged` says. */
  const walking = (judged: 'all' | 'prefilter only' = 'all') => {
    const runId = db.createRun(projectId, db.emptyStats());
    const collectionId = db.collectionOfRun(runId);
    const selectionId = db.selectionOfRun(runId);
    db.upsertChannel(collectionId, channel);
    db.insertPosts(collectionId, [post(1), post(2)]);
    for (const msgId of [1, 2]) db.setPrefilterVerdict(selectionId, '1', msgId, 'keep', null);
    if (judged === 'all') for (const msgId of [1, 2]) db.setJevVerdict(selectionId, '1', msgId, jev);
    return { runId, collectionId, selectionId };
  };
  const states = (run: { collectionId: string; selectionId: string }) => [
    db.collectionStatus(run.collectionId),
    db.selectionStatus(run.selectionId),
  ];

  it('are one of three states', () => {
    expect([...db.PART_STATUSES]).toEqual(['being_made', 'finished', 'incomplete']);
  });

  it('are being made while the walk runs, and finished once it is done', () => {
    const run = walking();
    expect(states(run)).toEqual(['being_made', 'being_made']);
    db.finishWalk(run.runId);
    expect(states(run)).toEqual(['finished', 'finished']);
    db.updateRun(run.runId, { status: 'failed', phase: 'failed', error: 'the writer is down' });
    expect(states(run)).toEqual(['finished', 'finished']);
  });

  it('are finished also when another program is writing at that moment', async () => {
    const run = walking();
    const other = spawn(process.execPath, ['-e', `
      const { DatabaseSync } = require('node:sqlite');
      const d = new DatabaseSync(${JSON.stringify(db.getDb().location())});
      d.exec("BEGIN IMMEDIATE; INSERT INTO settings VALUES ('other', 'program')");
      process.stdout.write('writing');
      setTimeout(() => d.exec('COMMIT'), 500);
    `]);
    await new Promise((resolve) => other.stdout.once('data', resolve));
    const gone = new Promise((resolve) => other.once('exit', resolve));
    db.finishWalk(run.runId);
    expect(states(run)).toEqual(['finished', 'finished']);
    await gone;
  });

  it.each([
    ['a post has no verdict of Jev', (run: { selectionId: string }) => db.setJevVerdict(run.selectionId, '1', 1, jev)],
    ['Jev did not answer for a post', (run: { selectionId: string }) => {
      db.setJevVerdict(run.selectionId, '1', 1, jev);
      db.setJevVerdict(run.selectionId, '1', 2, { relevance: 0, signal: 0, kind: null, keep: false, reason: 'jev_error' });
    }],
  ])('leave the selection incomplete when %s', (_name, judge) => {
    const run = walking('prefilter only');
    judge(run);
    db.finishWalk(run.runId);
    expect(states(run)).toEqual(['finished', 'incomplete']);
  });

  it.each(['failed', 'cancelled'] as const)('are incomplete when the run ends as %s in the walk', (status) => {
    const run = walking();
    db.updateRun(run.runId, { status, phase: status });
    expect(states(run)).toEqual(['incomplete', 'incomplete']);
    expect(db.listPosts(run.selectionId)).toHaveLength(2);
  });

  describe.each([
    ['finished', (runId: string) => db.finishWalk(runId)],
    ['incomplete', (runId: string) => db.updateRun(runId, { status: 'failed', phase: 'failed' })],
  ] as const)('once %s', (status, end) => {
    const writes: [string, 'collection' | 'selection', (run: { collectionId: string; selectionId: string }) => void][] = [
      ['upsertChannel', 'collection', (r) => db.upsertChannel(r.collectionId, { ...channel, title: 'Renamed' })],
      ['upsertChannel of a new channel', 'collection', (r) => db.upsertChannel(r.collectionId, { ...channel, tgId: '2' })],
      ['addEdge', 'collection', (r) => db.addEdge(r.collectionId, '1', '2')],
      ['insertPosts', 'collection', (r) => db.insertPosts(r.collectionId, [post(3)])],
      ['setPrefilterVerdict', 'selection', (r) => db.setPrefilterVerdict(r.selectionId, '1', 1, 'drop', 'too_short')],
      ['setJevVerdict', 'selection', (r) => db.setJevVerdict(r.selectionId, '1', 1, { ...jev, keep: false })],
    ];

    it.each(writes)('refuses %s and changes nothing', (_name, part, write) => {
      const run = walking();
      end(run.runId);
      const before = storedText(db.getDb());
      const id = part === 'collection' ? run.collectionId : run.selectionId;
      expect(() => write(run)).toThrow(`The ${part} ${id} is ${status} and can't change.`);
      expect(storedText(db.getDb())).toBe(before);
    });
  });

  it('can have a new selection and a new analysis, which can be filled', () => {
    const run = walking();
    db.finishWalk(run.runId);
    const selectionId = db.createSelection(run.collectionId);
    expect(db.selectionStatus(selectionId)).toBe('being_made');
    db.setPrefilterVerdict(selectionId, '1', 1, 'keep', null);
    db.setJevVerdict(selectionId, '1', 1, jev);
    db.setLlmVerdict(db.createAnalysis(run.selectionId), '1', 1, llm);
    expect(states(run)).toEqual(['finished', 'finished']);
    expect(() => db.insertPosts(run.collectionId, [post(3)])).toThrow(run.collectionId);
  });

  it('refuses a write into a collection or selection that does not exist', () => {
    expect(() => db.addEdge('col_none', '1', '2')).toThrow('col_none');
    expect(() => db.setPrefilterVerdict('sel_none', '1', 1, 'keep', null)).toThrow('sel_none');
  });

  it.each(['failed', 'cancelled'] as const)('take no digest of a run that was already %s', (status) => {
    const run = walking();
    db.finishWalk(run.runId);
    db.updateRun(run.runId, { status, phase: status });
    const before = storedText(db.getDb());
    const digest = () =>
      db.createDigest({
        projectId, runId: run.runId, title: 't', subtitle: 's', summary: 's', html: '<p></p>',
        doc: { title: 't', subtitle: 's', summary: 's', themes: [], sections: [], notable: [] }, meta: {} as DigestMeta,
      });
    expect(digest).toThrow(`The run ${run.runId} is ${status} and can't get a digest.`);
    expect(storedText(db.getDb())).toBe(before);
  });
});
