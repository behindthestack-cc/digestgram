import { beforeAll, describe, expect, it } from 'vitest';
import { loadPipeline, type Pipeline } from './fixtures/bubble.js';
import { storedAnalyses, storedText } from './helpers/storedRows.js';
import type { DigestMeta, LlmVerdict } from '../src/shared/types.js';

/** An analysis is one prompt run on one selection; the digest is the only kind. */

const verdict = (keep: boolean, gist: string): LlmVerdict => ({ keep, gist, topic: 'field notes', importance: 3 });

describe('analyses', () => {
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

  /** A run whose collection holds the posts 1 and 2 of one channel. */
  const walked = () => {
    const runId = db.createRun(projectId, db.emptyStats());
    db.insertPosts(
      db.collectionOfRun(runId),
      [1, 2].map((msgId) => ({
        channelTgId: '1', msgId, date: 2_000_000_000 - msgId, text: `post ${msgId}`, views: 1, forwards: 0,
        isForward: false, hasMedia: false, links: [],
      })),
    );
    return { runId, selectionId: db.selectionOfRun(runId) };
  };

  /** A digest whose every part holds `mark`. */
  const digest = (runId: string | null, mark: string, analysisId?: string) =>
    db.createDigest({
      projectId,
      runId,
      analysisId,
      title: `title ${mark}`,
      subtitle: `subtitle ${mark}`,
      summary: `summary ${mark}`,
      html: `<p>html ${mark}</p>`,
      doc: { title: `title ${mark}`, subtitle: 's', summary: 's', themes: [`theme ${mark}`], sections: [], notable: [] },
      meta: {} as DigestMeta,
    });

  const read = (selectionId: string, analysisId: string) =>
    db.listPosts(selectionId, { analysisId }).map((p) => [p.msgId, p.llm]);
  const kept = (selectionId: string, analysisId: string) =>
    db.listPosts(selectionId, { analysisId, stage: 'llm' }).map((p) => p.msgId);
  const statusOf = (analysisId: string) => storedAnalyses(db.getDb()).find((a) => a.id === analysisId)?.status;

  it('keeps the filter verdicts of two digests of one selection apart', () => {
    const { runId, selectionId } = walked();
    const first = db.createRunAnalysis(runId);
    const second = db.createAnalysis(selectionId);
    db.setLlmVerdict(first, '1', 1, verdict(true, 'first on 1'));
    db.setLlmVerdict(first, '1', 2, verdict(false, 'first on 2'));
    db.setLlmVerdict(second, '1', 2, verdict(true, 'second on 2'));
    const one = digest(runId, 'one', first);
    const two = digest(runId, 'two', second);

    expect(read(selectionId, first)).toEqual([[1, verdict(true, 'first on 1')], [2, verdict(false, 'first on 2')]]);
    expect(read(selectionId, second)).toEqual([[1, null], [2, verdict(true, 'second on 2')]]);
    expect(kept(selectionId, first)).toEqual([1]);
    expect(kept(selectionId, second)).toEqual([2]);
    expect(db.getDigest(one.id)!.title).toBe('title one');
    expect(db.getDigest(two.id)!.title).toBe('title two');
    expect(db.analysisOfRun(runId)).toBe(first);
    expect([statusOf(first), statusOf(second)]).toEqual(['done', 'done']);
  });

  it('has no verdicts where there is no analysis', () => {
    const { runId, selectionId } = walked();
    expect(db.analysisOfRun(runId)).toBe('');
    expect(read(selectionId, db.analysisOfRun(runId))).toEqual([[1, null], [2, null]]);
    expect(kept(selectionId, db.analysisOfRun(runId))).toEqual([]);
  });

  it('refuses a verdict on a finished analysis, and on a post that is not in its selection', () => {
    const { runId } = walked();
    const analysisId = db.createRunAnalysis(runId);
    expect(() => db.setLlmVerdict(analysisId, '1', 99, verdict(true, 'x'))).toThrow(/post 99 of channel 1/);
    digest(runId, 'done', analysisId);
    expect(() => db.setLlmVerdict(analysisId, '1', 1, verdict(true, 'x'))).toThrow(analysisId);
    expect(() => digest(runId, 'again', analysisId)).toThrow(analysisId);
  });

  it('gives a digest stored without filter verdicts an analysis of its own', () => {
    const { runId } = walked();
    digest(runId, 'unfiltered');
    expect(statusOf(db.analysisOfRun(runId))).toBe('done');
  });

  it('leaves nothing half when a digest cannot be stored', () => {
    const { runId } = walked();
    const before = storedAnalyses(db.getDb());
    db.getDb().exec("CREATE TEMP TRIGGER no_digest BEFORE INSERT ON digests BEGIN SELECT RAISE(ABORT, 'no room'); END");
    try {
      expect(() => digest(runId, 'lost')).toThrow(/no room/);
    } finally {
      db.getDb().exec('DROP TRIGGER no_digest');
    }
    expect(storedAnalyses(db.getDb())).toEqual(before);
    expect(db.analysisOfRun(runId)).toBe('');
  });

  it('names the full disk when a digest does not fit on it', () => {
    const { runId } = walked();
    const pages = db.getDb().prepare('PRAGMA page_count').get()!.page_count as number;
    // SQLite reports a full disk and a file at its page limit with the same error.
    db.getDb().exec(`PRAGMA max_page_count = ${pages + 10}`);
    try {
      expect(() => digest(runId, 'x'.repeat(500_000))).toThrow('database or disk is full');
    } finally {
      db.getDb().exec('PRAGMA max_page_count = 4294967294');
    }
    expect(db.analysisOfRun(runId)).toBe('');
    digest(runId, 'fits');
  });

  it('keeps the analysis and its verdicts, and nothing of the digest, when a digest is deleted', () => {
    const { runId, selectionId } = walked();
    const analysisId = db.createRunAnalysis(runId);
    db.setLlmVerdict(analysisId, '1', 1, verdict(true, 'stays'));
    const gone = digest(runId, 'Zanzibar', analysisId);

    db.deleteDigest(gone.id);

    expect(db.getDigest(gone.id)).toBeNull();
    expect(statusOf(analysisId)).toBe('digest_deleted');
    expect(read(selectionId, analysisId)).toEqual([[1, verdict(true, 'stays')], [2, null]]);
    expect(storedText(db.getDb())).not.toContain('Zanzibar');
  });
});
