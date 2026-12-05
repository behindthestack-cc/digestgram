import { beforeAll, describe, expect, it } from 'vitest';
import { loadPipeline, type Pipeline } from './fixtures/bubble.js';
import type { DigestMeta, RunStats } from '../src/shared/types.js';

describe('rows written before the version stamp (through the temporary SQLite)', () => {
  let db: Pipeline['db'];
  let projectId: string;

  beforeAll(async () => {
    ({ db } = await loadPipeline());
    projectId = db.createProject({
      name: 'Old rows',
      brief: { description: 'd', answers: [], keywords: [], topicStatement: 't', exclusions: [] },
      seeds: [],
      settings: { depth: 1, lookbackHours: 24, postsPerChannel: 10, maxChannelsTotal: 10, maxSimilarPerChannel: 5, language: 'en' },
    }).id;
  });

  it('a run row without appVersion reads back with the field absent and the rest unchanged', () => {
    const stats: RunStats = { ...db.emptyStats(), models: { planner: 'p', filter: 'f', writer: 'w', jev: 'j' } };
    delete stats.appVersion;
    const id = db.createRun(projectId, stats);
    const run = db.getRun(id)!;
    expect('appVersion' in run.stats).toBe(false);
    expect(run.stats).toEqual(stats);
  });

  it('a digest row without appVersion reads back with the field absent and the rest unchanged', () => {
    const meta: DigestMeta = {
      projectName: 'Old rows',
      topicStatement: 't',
      windowFrom: 'a',
      windowTo: 'b',
      channelsCount: 1,
      postsConsidered: 2,
      postsInDigest: 1,
      models: { writer: 'w', filter: null, jev: null },
      costUsd: 0.5,
      generatedAt: 'now',
      depth: 1,
    };
    const created = db.createDigest({
      projectId,
      runId: null,
      title: 'T',
      subtitle: 'S',
      summary: 'Sum',
      html: '<p>x</p>',
      doc: { title: 'T', subtitle: 'S', summary: 'Sum', sections: [] } as never,
      meta,
    });
    const digest = db.getDigest(created.id)!;
    expect('appVersion' in digest.meta).toBe(false);
    expect(digest.meta).toEqual(meta);
  });
});
