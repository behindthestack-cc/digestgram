import { beforeAll, describe, expect, it } from 'vitest';
import { loadPipeline, type Pipeline } from './fixtures/bubble.js';
import type { JevVerdict } from '../src/shared/types.js';

/** A selection holds the prefilter's and Jev's verdicts on the posts of one collection. */

const KEPT: JevVerdict = { relevance: 0.9, signal: 0.8, kind: 'news', keep: true, reason: null };
const OFF_TOPIC: JevVerdict = { relevance: 0.1, signal: 0.2, kind: 'other', keep: false, reason: 'jev_off_topic' };

describe('selections', () => {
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

  /** A run whose collection holds the posts 1, 2 and 3 of one channel, newest first. */
  const walked = () => {
    const runId = db.createRun(projectId, db.emptyStats());
    const collectionId = db.collectionOfRun(runId);
    db.insertPosts(
      collectionId,
      [1, 2, 3].map((msgId) => ({
        channelTgId: '1', msgId, date: 2_000_000_000 - msgId, text: `post ${msgId}`, views: 1, forwards: 0,
        isForward: false, hasMedia: false, links: [],
      })),
    );
    return { runId, collectionId, selectionId: db.selectionOfRun(runId) };
  };

  const verdicts = (selectionId: string) =>
    db.listPosts(selectionId).map((p) => [p.msgId, p.prefilter, p.prefilterReason, p.jev]);
  const ids = (selectionId: string, stage: 'prefilter' | 'jev') => db.listPosts(selectionId, { stage }).map((p) => p.msgId);

  it('keeps different verdicts for one collection in each selection', () => {
    const { collectionId, selectionId: first } = walked();
    const second = db.createSelection(collectionId);

    db.setPrefilterVerdict(first, '1', 1, 'keep', null);
    db.setPrefilterVerdict(first, '1', 2, 'drop', 'too_short');
    db.setPrefilterVerdict(first, '1', 3, 'keep', null);
    db.setJevVerdict(first, '1', 1, KEPT);
    db.setJevVerdict(first, '1', 3, OFF_TOPIC);
    const asFirstMade = verdicts(first);

    db.setPrefilterVerdict(second, '1', 1, 'drop', 'ad');
    db.setPrefilterVerdict(second, '1', 2, 'keep', null);
    db.setPrefilterVerdict(second, '1', 3, 'keep', null);
    db.setJevVerdict(second, '1', 2, KEPT);
    db.setJevVerdict(second, '1', 3, KEPT);

    expect(verdicts(first)).toEqual(asFirstMade);
    expect(asFirstMade).toEqual([
      [1, 'keep', null, KEPT],
      [2, 'drop', 'too_short', null],
      [3, 'keep', null, OFF_TOPIC],
    ]);
    expect(verdicts(second)).toEqual([
      [1, 'drop', 'ad', null],
      [2, 'keep', null, KEPT],
      [3, 'keep', null, KEPT],
    ]);
    expect(ids(first, 'jev')).toEqual([1]);
    expect(ids(second, 'jev')).toEqual([2, 3]);
    expect(ids(first, 'prefilter')).toEqual([1, 3]);
  });

  it('lists a post it has not judged as kept, with no reason and no Jev verdict', () => {
    const { selectionId } = walked();
    db.setPrefilterVerdict(selectionId, '1', 2, 'drop', 'ad');

    expect(verdicts(selectionId)).toEqual([
      [1, 'keep', null, null],
      [2, 'drop', 'ad', null],
      [3, 'keep', null, null],
    ]);
    expect(ids(selectionId, 'prefilter')).toEqual([1, 3]);
  });

  it('refuses a verdict on a post that is not in its collection', () => {
    const { selectionId } = walked();
    expect(() => db.setPrefilterVerdict(selectionId, '1', 99, 'keep', null)).toThrow(/post 99 of channel 1/);
    expect(() => db.setPrefilterVerdict('sel_missing', '1', 1, 'keep', null)).toThrow(/sel_missing/);
    expect(() => db.setJevVerdict(selectionId, '2', 1, KEPT)).toThrow(/post 1 of channel 2/);
  });

  it('refuses a Jev verdict on a post the prefilter has not judged', () => {
    const { selectionId } = walked();
    expect(() => db.setJevVerdict(selectionId, '1', 1, KEPT)).toThrow(/post 1 of channel 1/);
  });

  it('has nothing for a run that does not exist', () => {
    expect(db.listPosts(db.selectionOfRun('run_missing'))).toEqual([]);
  });
});
