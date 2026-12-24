import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ProjectBrief, ProjectSettings } from '../src/shared/types.js';
import { countSelected, countStored, storedAnalyses, storedFilterVerdicts } from './helpers/storedRows.js';

// The project oracle at module level: a temporary database and a throwaway config, reached only
// through the database facade (src/server/db.ts). Corrupt rows are written with raw SQL through
// db.getDb(). Ids and timestamps are checked by shape, never by value.

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-projects-'));
const real = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  real
    .replace('./data/digestgram.sqlite', path.join(tmp, 'test.sqlite'))
    .replace('./data/telegram.session', path.join(tmp, 'telegram.session')),
);

type Db = typeof import('../src/server/db.js');

const EMPTY_BRIEF: ProjectBrief = { description: '', answers: [], keywords: [], topicStatement: '', exclusions: [] };
const DEFAULT_SETTINGS: ProjectSettings = {
  depth: 1,
  lookbackHours: 72,
  postsPerChannel: 100,
  maxChannelsTotal: 60,
  maxSimilarPerChannel: 12,
  language: 'auto',
};
const BRIEF: ProjectBrief = {
  description: 'Central banks',
  answers: [{ questionId: 'q1', question: 'Which?', answer: 'ECB' }],
  keywords: ['rates'],
  topicStatement: 'Monetary policy',
  exclusions: ['crypto'],
};
const SETTINGS: ProjectSettings = {
  depth: 2,
  lookbackHours: 48,
  postsPerChannel: 50,
  maxChannelsTotal: 20,
  maxSimilarPerChannel: 5,
  language: 'en',
  reasoningEffort: 'high',
};
const SEEDS = [
  { tgId: '1', username: 'alpha', title: 'Alpha', participants: 1000 },
  { tgId: '2', username: null, title: 'Beta', participants: null },
];

describe('projects through the database facade', () => {
  let db: Db;

  beforeAll(async () => {
    db = await import('../src/server/db.js');
  });

  /** Insert a row with raw SQL, bypassing createProject, so any column can hold anything. */
  const rawProject = (cols: { brief: string; seeds: string; settings: string }): string => {
    const id = `prj_raw_${Math.random().toString(36).slice(2)}`;
    db.getDb()
      .prepare(
        `INSERT INTO projects (id, name, brief_json, seeds_json, settings_json, created_at, updated_at)
         VALUES (?, 'Raw', ?, ?, ?, '2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z')`,
      )
      .run(id, cols.brief, cols.seeds, cols.settings);
    return id;
  };

  const count = (table: string, col: string, id: string): number =>
    Number((db.getDb().prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${col} = ?`).get(id) as { n: number }).n);

  describe('createProject and getProject', () => {
    it('round-trips a typed project', () => {
      const created = db.createProject({ name: 'Round trip', brief: BRIEF, seeds: SEEDS, settings: SETTINGS });
      expect(created.id).toMatch(/^prj_/);
      expect(created.createdAt).toMatch(/^\d{4}-\d\d-\d\dT/);
      expect(created.updatedAt).toBe(created.createdAt);
      const { id, createdAt, updatedAt, ...rest } = created;
      expect(rest).toEqual({ name: 'Round trip', brief: BRIEF, seeds: SEEDS, settings: SETTINGS });
      expect(db.getProject(id)).toEqual(created);
      expect(createdAt).toBe(updatedAt);
    });

    it('stores a project with no seeds, as the trusted insert does not validate', () => {
      const p = db.createProject({ name: 'No seeds', brief: BRIEF, seeds: [], settings: SETTINGS });
      expect(db.getProject(p.id)!.seeds).toEqual([]);
    });

    it('returns null for an unknown id', () => {
      expect(db.getProject('prj_missing')).toBeNull();
    });
  });

  describe('fallbacks for a column that is empty or does not parse', () => {
    it('an empty brief, settings and seeds column read back with today\'s fallbacks', () => {
      const id = rawProject({ brief: '', seeds: '', settings: '' });
      const p = db.getProject(id)!;
      expect(p.brief).toEqual(EMPTY_BRIEF);
      expect(p.seeds).toEqual([]);
      expect(p.settings).toEqual(DEFAULT_SETTINGS);
    });

    it('columns that do not parse read back with the same fallbacks', () => {
      const id = rawProject({ brief: '{not json', seeds: '[1,', settings: 'oops' });
      const p = db.getProject(id)!;
      expect(p.brief).toEqual(EMPTY_BRIEF);
      expect(p.seeds).toEqual([]);
      expect(p.settings).toEqual(DEFAULT_SETTINGS);
    });

    it('a corrupt column falls back on its own, leaving the valid columns as stored', () => {
      const id = rawProject({ brief: JSON.stringify(BRIEF), seeds: JSON.stringify(SEEDS), settings: '' });
      const p = db.getProject(id)!;
      expect(p.brief).toEqual(BRIEF);
      expect(p.seeds).toEqual(SEEDS);
      expect(p.settings).toEqual(DEFAULT_SETTINGS);
    });

    it('a parsable partial settings object reads back as stored, with nothing filled in', () => {
      const id = rawProject({ brief: JSON.stringify(BRIEF), seeds: '[]', settings: '{"depth":3}' });
      expect(db.getProject(id)!.settings).toEqual({ depth: 3 });
    });

    it('a parsable partial brief reads back as stored, with nothing filled in', () => {
      const id = rawProject({ brief: '{"description":"only this"}', seeds: '[]', settings: JSON.stringify(SETTINGS) });
      expect(db.getProject(id)!.brief).toEqual({ description: 'only this' });
    });

    it('listProjects applies the same fallbacks', () => {
      const id = rawProject({ brief: '', seeds: '', settings: '' });
      const row = db.listProjects().find((p) => p.id === id)!;
      expect(row.brief).toEqual(EMPTY_BRIEF);
      expect(row.seeds).toEqual([]);
      expect(row.settings).toEqual(DEFAULT_SETTINGS);
    });
  });

  describe('listProjects', () => {
    it('returns runCount and digestCount for each project', () => {
      const withData = db.createProject({ name: 'Counted', brief: BRIEF, seeds: SEEDS, settings: SETTINGS });
      const empty = db.createProject({ name: 'Uncounted', brief: BRIEF, seeds: SEEDS, settings: SETTINGS });
      db.createRun(withData.id, db.emptyStats());
      db.createRun(withData.id, db.emptyStats());
      for (const title of ['one', 'two', 'three']) addDigest(withData.id, title);

      const list = db.listProjects();
      const counted = list.find((p) => p.id === withData.id)!;
      const uncounted = list.find((p) => p.id === empty.id)!;
      expect(counted.runCount).toBe(2);
      expect(counted.digestCount).toBe(3);
      expect(uncounted.runCount).toBe(0);
      expect(uncounted.digestCount).toBe(0);
      expect(counted.name).toBe('Counted');
      expect(counted.settings).toEqual(SETTINGS);
    });

    it('lists the newest project first', async () => {
      const a = db.createProject({ name: 'Older', brief: BRIEF, seeds: SEEDS, settings: SETTINGS });
      await new Promise((r) => setTimeout(r, 5));
      const b = db.createProject({ name: 'Newer', brief: BRIEF, seeds: SEEDS, settings: SETTINGS });
      const ids = db.listProjects().map((p) => p.id);
      expect(ids.indexOf(b.id)).toBeLessThan(ids.indexOf(a.id));
    });
  });

  function addDigest(projectId: string, title: string, runId: string | null = null) {
    return db.createDigest({
      projectId,
      runId,
      title,
      subtitle: 's',
      summary: 'sum',
      html: '<p>x</p>',
      doc: { title, subtitle: 's', summary: 'sum', themes: [], sections: [], notable: [] },
      meta: {
        projectName: 'p',
        topicStatement: 't',
        windowFrom: '2020-01-01',
        windowTo: '2020-01-02',
        channelsCount: 1,
        postsConsidered: 1,
        postsInDigest: 1,
        models: { writer: 'w', filter: null, jev: null },
        costUsd: 0,
        generatedAt: '2020-01-02T00:00:00.000Z',
        depth: 1,
      },
    });
  }

  describe('deleteProject', () => {
    it('removes the project, its runs and digests, and the rows that hang off its runs', () => {
      const doomed = db.createProject({ name: 'Doomed', brief: BRIEF, seeds: SEEDS, settings: SETTINGS });
      const kept = db.createProject({ name: 'Kept', brief: BRIEF, seeds: SEEDS, settings: SETTINGS });
      const hang = (projectId: string) => {
        const runId = db.createRun(projectId, db.emptyStats());
        db.upsertChannel(db.collectionOfRun(runId), {
          tgId: '1',
          username: 'alpha',
          title: 'Alpha',
          about: null,
          participants: 10,
          depth: 0,
          discoveredVia: null,
          status: 'queued',
          score: null,
          reason: null,
          stats: { postsFetched: 0, postsAfterPrefilter: 0, postsAfterJev: 0, meanRelevance: 0, meanSignal: 0, keptRatio: 0 },
        });
        db.addEdge(db.collectionOfRun(runId), '1', '2');
        db.insertPosts(db.collectionOfRun(runId), [
          { channelTgId: '1', msgId: 1, date: 1_600_000_000, text: 'post', views: 1, forwards: 0, isForward: false, hasMedia: false, links: [] },
        ]);
        db.setPrefilterVerdict(db.selectionOfRun(runId), '1', 1, 'keep', null);
        db.appendEvent(runId, { type: 'log', level: 'info', message: 'hello' });
        const analysisId = db.createRunAnalysis(runId);
        db.setLlmVerdict(analysisId, '1', 1, { keep: true, gist: 'g', topic: 't', importance: 1 });
        addDigest(projectId, 'D', runId);
        // And a second one that is deleted again, whose analysis stays until the project goes.
        addDigest(projectId, 'E', runId);
        db.deleteDigest(db.listDigests(projectId).find((d) => d.title === 'E')!.id);
        return runId;
      };
      const earlier = storedAnalyses(db.getDb()).length;
      const verdictsBefore = storedFilterVerdicts(db.getDb()).length;
      const countAnalyses = () => storedAnalyses(db.getDb()).length - earlier;
      const doomedRun = hang(doomed.id);
      const keptRun = hang(kept.id);
      const doomedCollection = db.collectionOfRun(doomedRun);
      const keptCollection = db.collectionOfRun(keptRun);
      const collections = (projectId: string) => count('collections', 'project_id', projectId);
      expect(collections(doomed.id)).toBe(1);

      expect(countAnalyses()).toBe(4);

      db.deleteProject(doomed.id);

      expect(countAnalyses()).toBe(2);
      expect(storedFilterVerdicts(db.getDb())).toHaveLength(verdictsBefore + 1);
      expect(db.getProject(doomed.id)).toBeNull();
      expect(db.listProjects().some((p) => p.id === doomed.id)).toBe(false);
      expect(db.listRuns(doomed.id)).toEqual([]);
      expect(db.listDigests(doomed.id)).toEqual([]);
      expect(count('runs', 'project_id', doomed.id)).toBe(0);
      expect(count('digests', 'project_id', doomed.id)).toBe(0);
      expect(collections(doomed.id)).toBe(0);
      expect(countSelected(db.getDb(), doomedCollection)).toEqual({ selections: 0, verdicts: 0 });
      for (const table of ['channels', 'edges', 'posts'] as const) {
        expect(countStored(db.getDb(), table, doomedCollection)).toBe(0);
      }
      expect(count('run_events', 'run_id', doomedRun)).toBe(0);

      // The other project and everything under it stays.
      expect(db.getProject(kept.id)).not.toBeNull();
      expect(count('runs', 'project_id', kept.id)).toBe(1);
      expect(count('digests', 'project_id', kept.id)).toBe(1);
      expect(collections(kept.id)).toBe(1);
      expect(countSelected(db.getDb(), keptCollection)).toEqual({ selections: 1, verdicts: 1 });
      for (const table of ['channels', 'edges', 'posts'] as const) {
        expect(countStored(db.getDb(), table, keptCollection)).toBe(1);
      }
      expect(count('run_events', 'run_id', keptRun)).toBe(1);
    });

    it('leaves a digest of another project that was made from one of its runs', () => {
      const doomed = db.createProject({ name: 'Doomed run', brief: BRIEF, seeds: SEEDS, settings: SETTINGS });
      const kept = db.createProject({ name: 'Digest from elsewhere', brief: BRIEF, seeds: SEEDS, settings: SETTINGS });
      const digest = addDigest(kept.id, 'D', db.createRun(doomed.id, db.emptyStats()));

      db.deleteProject(doomed.id);

      expect(db.listDigests(kept.id).map((d) => d.id)).toEqual([digest.id]);
    });

    it('leaves the collection when a digest of its run is deleted', () => {
      const project = db.createProject({ name: 'Digest gone', brief: BRIEF, seeds: SEEDS, settings: SETTINGS });
      const runId = db.createRun(project.id, db.emptyStats());
      db.addEdge(db.collectionOfRun(runId), '1', '2');
      addDigest(project.id, 'D', runId);

      db.deleteDigest(db.listDigests(project.id)[0]!.id);

      expect(db.listEdges(db.collectionOfRun(runId))).toEqual([{ from: '1', to: '2' }]);
      expect(count('collections', 'project_id', project.id)).toBe(1);
    });

    it('does nothing for an unknown id', () => {
      expect(() => db.deleteProject('prj_missing')).not.toThrow();
    });
  });
});
