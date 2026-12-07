import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ProjectBrief } from '../src/shared/types.js';

// The brief's new fields (spec #38, ticket #43) at the project module edge, with the real
// stored rows from tests/fixtures/real-projects.json inserted raw into a throwaway database.

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-brief-'));
const real = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  real
    .replace('./data/digestgram.sqlite', path.join(tmp, 'test.sqlite'))
    .replace('./data/telegram.session', path.join(tmp, 'telegram.session')),
);

type Db = typeof import('../src/server/db.js');
type Fixture = {
  id: string;
  name: string;
  brief_json: string;
  seeds_json: string;
  settings_json: string;
  created_at: string;
  updated_at: string;
};
const FIXTURES: Fixture[] = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), 'tests', 'fixtures', 'real-projects.json'), 'utf8'),
);

const NEW_BRIEF: ProjectBrief = {
  description: 'Central banks',
  answers: [
    { questionId: 'q1', question: 'Language?', answer: 'English', round: 1, how: 'recommended', target: 'settings.language' },
    { questionId: 'q2', question: 'Topics?', answer: 'Rates', round: 2, how: 'own', target: 'brief.coverage' },
    { questionId: 'q3', question: 'Sections?', answer: 'x', round: 2, how: 'doesnt_matter', target: 'context' },
  ],
  keywords: ['rates'],
  topicStatement: 'Central bank decisions.',
  coverage: ['Rates', 'Inflation'],
  sections: ['Headlines', 'Markets', 'Outlook'],
  filterRules: ['Drop posts that promote crypto.'],
  sourceNote: 'The channels lean pro-market.',
  roundNotes: ['Keep it short.'],
};

describe('the brief at the project module edge', () => {
  let db: Db;
  let projects: typeof import('../src/server/projects.js');
  let briefs: typeof import('../src/shared/brief.js');

  beforeAll(async () => {
    db = await import('../src/server/db.js');
    projects = await import('../src/server/projects.js');
    briefs = await import('../src/shared/brief.js');
  });

  const insertFixture = (f: Fixture): void => {
    db.getDb()
      .prepare(
        `INSERT INTO projects (id, name, brief_json, seeds_json, settings_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(f.id, f.name, f.brief_json, f.seeds_json, f.settings_json, f.created_at, f.updated_at);
  };
  const body = (brief: unknown) => {
    const f = FIXTURES[0]!;
    return { name: 'New shape', brief, seeds: JSON.parse(f.seeds_json), settings: JSON.parse(f.settings_json) };
  };

  it('loads both real rows exactly as stored', () => {
    for (const f of FIXTURES) {
      insertFixture(f);
      const p = projects.getProject(f.id)!;
      expect(p.brief).toEqual(JSON.parse(f.brief_json));
      expect(p.seeds).toEqual(JSON.parse(f.seeds_json));
      expect(p.settings).toEqual(JSON.parse(f.settings_json));
      expect(p.brief).not.toHaveProperty('filterRules');
      expect(p.brief).not.toHaveProperty('coverage');
      const raw = db.getDb().prepare('SELECT brief_json FROM projects WHERE id = ?').get(f.id) as { brief_json: string };
      expect(raw.brief_json).toBe(f.brief_json);
    }
  });

  it('creates a brief in the new shape and reads it back whole', () => {
    const r = projects.createProjectFrom(body(NEW_BRIEF));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.project.brief).toEqual(NEW_BRIEF);
    expect(projects.getProject(r.project.id)!.brief).toEqual(NEW_BRIEF);
  });

  it('patches a brief in the new shape and it round-trips', () => {
    const f = { ...FIXTURES[1]!, id: 'prj_patch_copy' };
    insertFixture(f);
    const r = projects.patchProject(f.id, { brief: NEW_BRIEF });
    expect(r.ok).toBe(true);
    expect(projects.getProject(f.id)!.brief).toEqual(NEW_BRIEF);
  });

  it('a patch replaces the whole brief, keeping no new field from before (ADR 0001)', () => {
    const created = projects.createProjectFrom(body(NEW_BRIEF));
    if (!created.ok) throw new Error('create failed');
    const slim = { description: 'Only this', answers: [], keywords: [], topicStatement: 'One.' };
    const r = projects.patchProject(created.project.id, { brief: slim });
    expect(r.ok).toBe(true);
    const stored = projects.getProject(created.project.id)!.brief;
    expect(stored).not.toHaveProperty('coverage');
    expect(stored).not.toHaveProperty('sections');
    expect(stored).not.toHaveProperty('filterRules');
    expect(stored.description).toBe('Only this');
  });

  it('still accepts exclusions as a legacy key', () => {
    const r = projects.createProjectFrom(body({ ...NEW_BRIEF, exclusions: ['crypto'] }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.project.brief.exclusions).toEqual(['crypto']);
  });

  it('stores more than five coverage topics on create and patch, as the brief check only warns', () => {
    const six = ['1', '2', '3', '4', '5', '6'];
    const created = projects.createProjectFrom(body({ ...NEW_BRIEF, coverage: six }));
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(projects.getProject(created.project.id)!.brief.coverage).toEqual(six);
    const patched = projects.patchProject(created.project.id, { brief: { ...NEW_BRIEF, coverage: [...six, '7'] } });
    expect(patched.ok).toBe(true);
    expect(projects.getProject(created.project.id)!.brief.coverage).toEqual([...six, '7']);
  });

  it('refuses an unknown answer how', () => {
    const bad = { ...NEW_BRIEF, answers: [{ questionId: 'q', question: 'q', answer: 'a', how: 'nope' }] };
    expect(projects.createProjectFrom(body(bad)).ok).toBe(false);
  });

  it('reads legacy exclusions as the filter rules when there are none, without rewriting', () => {
    for (const f of FIXTURES) {
      const copy = { ...f, id: `${f.id}_legacy` };
      insertFixture(copy);
      const stored = JSON.parse(f.brief_json) as ProjectBrief;
      expect(briefs.briefFilterRules(projects.getProject(copy.id)!.brief)).toEqual(stored.exclusions);
    }
    expect(briefs.briefFilterRules({ ...NEW_BRIEF, exclusions: ['old'] })).toEqual(['Drop posts that promote crypto.']);
    expect(briefs.briefFilterRules({ ...NEW_BRIEF, filterRules: undefined, exclusions: ['old'] })).toEqual(['old']);
    expect(briefs.briefFilterRules({ ...NEW_BRIEF, filterRules: undefined })).toEqual([]);
  });
});
