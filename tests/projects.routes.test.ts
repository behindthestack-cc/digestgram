import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/server/api.js';
import * as db from '../src/server/db.js';
import { briefInNewShape, briefToSave } from '../src/shared/brief.js';

// The project oracle at route level: buildApp() and app.inject on a throwaway database and
// config, set up as tests/api.test.ts does. Stored rows are read through the database facade.
// Ids and timestamps are checked by shape or replaced before comparing, never pinned by value.
// Only behaviour that survives the validated PATCH (spec #25, ticket 4) is pinned for PATCH.

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-projects-routes-'));
const real = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  real
    .replace('./data/digestgram.sqlite', path.join(tmp, 'test.sqlite'))
    .replace('./data/telegram.session', path.join(tmp, 'telegram.session')),
);

const BRIEF = {
  description: 'Central banks',
  answers: [{ questionId: 'q1', question: 'Which?', answer: 'ECB' }],
  keywords: ['rates'],
  topicStatement: 'Monetary policy',
  exclusions: ['crypto'],
};
const SEED = { tgId: '1', username: 'alpha', title: 'Alpha', participants: 1000 };
const SETTINGS = {
  depth: 2,
  lookbackHours: 48,
  postsPerChannel: 50,
  maxChannelsTotal: 20,
  maxSimilarPerChannel: 5,
  language: 'en',
  reasoningEffort: 'high',
};
const valid = () => ({ name: 'Rates watch', brief: BRIEF, seeds: [SEED], settings: { ...SETTINGS } });

/** Replace the generated id and timestamps so a project body can be compared whole. */
function normalise<T extends { project: { id: string; createdAt: string; updatedAt: string } }>(body: T) {
  expect(body.project.id).toMatch(/^prj_/);
  expect(body.project.createdAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  expect(body.project.updatedAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  return { ...body, project: { ...body.project, id: '<id>', createdAt: '<ts>', updatedAt: '<ts>' } };
}

describe('project routes', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  const post = (payload: unknown) => app.inject({ method: 'POST', url: '/api/projects', payload: payload as object });
  const postRaw = (payload: string) =>
    app.inject({ method: 'POST', url: '/api/projects', headers: { 'content-type': 'application/json' }, payload });
  const patch = (id: string, payload: unknown) =>
    app.inject({ method: 'PATCH', url: `/api/projects/${id}`, payload: payload as object });
  const get = (id: string) => app.inject({ method: 'GET', url: `/api/projects/${id}` });
  const create = async (body: unknown = valid()) => {
    const res = await post(body);
    expect(res.statusCode).toBe(201);
    return res.json().project as { id: string; createdAt: string; updatedAt: string; [k: string]: unknown };
  };
  const storedSettingsJson = (id: string) =>
    (db.getDb().prepare('SELECT settings_json FROM projects WHERE id = ?').get(id) as { settings_json: string }).settings_json;

  describe('POST /api/projects', () => {
    it('returns 201 and the project for a valid body', async () => {
      const res = await post(valid());
      expect(res.statusCode).toBe(201);
      expect(normalise(res.json())).toEqual({
        project: { id: '<id>', name: 'Rates watch', brief: BRIEF, seeds: [SEED], settings: SETTINGS, createdAt: '<ts>', updatedAt: '<ts>' },
      });
    });

    it('trims the name', async () => {
      const res = await post({ ...valid(), name: '  Padded name  ' });
      expect(res.statusCode).toBe(201);
      expect(res.json().project.name).toBe('Padded name');
    });

    it('fills the defaults: brief fields, participants null, language auto', async () => {
      const res = await post({
        name: 'Defaults',
        brief: {},
        seeds: [{ tgId: '9', username: null, title: 'Nine' }],
        settings: { depth: 1, lookbackHours: 72, postsPerChannel: 100, maxChannelsTotal: 60, maxSimilarPerChannel: 12 },
      });
      expect(res.statusCode).toBe(201);
      expect(normalise(res.json())).toEqual({
        project: {
          id: '<id>',
          name: 'Defaults',
          brief: { description: '', answers: [], keywords: [], topicStatement: '', exclusions: [] },
          seeds: [{ tgId: '9', username: null, title: 'Nine', participants: null }],
          settings: { depth: 1, lookbackHours: 72, postsPerChannel: 100, maxChannelsTotal: 60, maxSimilarPerChannel: 12, language: 'auto' },
          createdAt: '<ts>',
          updatedAt: '<ts>',
        },
      });
    });

    it('accepts every settings field at both ends of its range', async () => {
      const low = { depth: 0, lookbackHours: 1, postsPerChannel: 10, maxChannelsTotal: 1, maxSimilarPerChannel: 1 };
      const high = { depth: 4, lookbackHours: 2160, postsPerChannel: 400, maxChannelsTotal: 300, maxSimilarPerChannel: 50 };
      for (const settings of [low, high]) {
        const res = await post({ ...valid(), settings });
        expect(res.statusCode).toBe(201);
        expect(res.json().project.settings).toEqual({ ...settings, language: 'auto' });
      }
    });

    describe('refusals', () => {
      const refused = async (payload: unknown, message: string) => {
        const res = await post(payload);
        expect(res.statusCode).toBe(400);
        expect(res.json()).toEqual({ error: message });
      };
      const withSettings = (over: Record<string, unknown>) => ({ ...valid(), settings: { ...SETTINGS, ...over } });

      it('a name too short after trimming', async () => {
        await refused({ ...valid(), name: ' a ' }, 'Too small: expected string to have >=2 characters');
      });
      it('a name too long', async () => {
        await refused({ ...valid(), name: 'x'.repeat(121) }, 'Too big: expected string to have <=120 characters');
      });
      it('no seeds', async () => {
        await refused({ ...valid(), seeds: [] }, 'Pick at least one seed channel.');
      });
      it('depth out of range', async () => {
        await refused(withSettings({ depth: 5 }), 'Too big: expected number to be <=4');
        await refused(withSettings({ depth: -1 }), 'Too small: expected number to be >=0');
      });
      it('lookbackHours out of range', async () => {
        await refused(withSettings({ lookbackHours: 0 }), 'Too small: expected number to be >=1');
        await refused(withSettings({ lookbackHours: 2161 }), 'Too big: expected number to be <=2160');
      });
      it('postsPerChannel out of range', async () => {
        await refused(withSettings({ postsPerChannel: 9 }), 'Too small: expected number to be >=10');
        await refused(withSettings({ postsPerChannel: 401 }), 'Too big: expected number to be <=400');
      });
      it('maxChannelsTotal out of range', async () => {
        await refused(withSettings({ maxChannelsTotal: 0 }), 'Too small: expected number to be >=1');
        await refused(withSettings({ maxChannelsTotal: 301 }), 'Too big: expected number to be <=300');
      });
      it('maxSimilarPerChannel out of range', async () => {
        await refused(withSettings({ maxSimilarPerChannel: 0 }), 'Too small: expected number to be >=1');
        await refused(withSettings({ maxSimilarPerChannel: 51 }), 'Too big: expected number to be <=50');
      });
      it('a non-integer settings value', async () => {
        await refused(withSettings({ depth: 1.5 }), 'Invalid input: expected int, received number');
      });
      it('a missing settings field', async () => {
        for (const key of ['depth', 'lookbackHours', 'postsPerChannel', 'maxChannelsTotal', 'maxSimilarPerChannel']) {
          const { [key]: _omitted, ...settings } = SETTINGS as Record<string, unknown>;
          await refused({ ...valid(), settings }, 'Invalid input: expected number, received undefined');
        }
      });
      it('an invalid reasoningEffort', async () => {
        await refused(withSettings({ reasoningEffort: 'extreme' }), 'Invalid option: expected one of "minimal"|"low"|"medium"|"high"');
      });
      it('a null body', async () => {
        const res = await postRaw('null');
        expect(res.statusCode).toBe(400);
        expect(res.json()).toEqual({ error: 'Invalid input: expected object, received null' });
      });
      it('a missing body', async () => {
        const res = await app.inject({ method: 'POST', url: '/api/projects' });
        expect(res.statusCode).toBe(400);
        expect(res.json()).toEqual({ error: 'Invalid input: expected object, received undefined' });
      });
      it('stores nothing for a refused body', async () => {
        const before = (await app.inject({ method: 'GET', url: '/api/projects' })).json().projects.length;
        await post({ ...valid(), seeds: [] });
        const after = (await app.inject({ method: 'GET', url: '/api/projects' })).json().projects.length;
        expect(after).toBe(before);
      });
    });
  });

  describe('GET', () => {
    it('GET /api/projects lists projects with run and digest counts', async () => {
      const p = await create({ ...valid(), name: 'Listed project' });
      db.createRun(p.id, db.emptyStats());
      const res = await app.inject({ method: 'GET', url: '/api/projects' });
      expect(res.statusCode).toBe(200);
      const listed = (res.json().projects as { id: string }[]).find((x) => x.id === p.id);
      expect(listed).toEqual({ ...p, runCount: 1, digestCount: 0 });
    });

    it('GET /api/projects/:id returns the project with its runs and digests', async () => {
      const p = await create();
      const runId = db.createRun(p.id, db.emptyStats());
      const res = await get(p.id);
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(Object.keys(body)).toEqual(['project', 'runs', 'digests']);
      expect(body.project).toEqual(p);
      expect(body.runs).toHaveLength(1);
      expect(body.runs[0]).toMatchObject({ id: runId, projectId: p.id, status: 'running' });
      expect(body.digests).toEqual([]);
    });

    it('GET /api/projects/:id answers 404 for an unknown id', async () => {
      const res = await get('prj_missing');
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: 'Project not found.' });
    });
  });

  describe('DELETE /api/projects/:id', () => {
    it('answers { ok: true } and the project is gone afterwards', async () => {
      const p = await create();
      const res = await app.inject({ method: 'DELETE', url: `/api/projects/${p.id}` });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ ok: true });
      expect((await get(p.id)).statusCode).toBe(404);
      const list = (await app.inject({ method: 'GET', url: '/api/projects' })).json().projects as { id: string }[];
      expect(list.some((x) => x.id === p.id)).toBe(false);
    });

    it('also answers { ok: true } for an unknown id', async () => {
      const res = await app.inject({ method: 'DELETE', url: '/api/projects/prj_missing' });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ ok: true });
    });
  });

  describe('PATCH /api/projects/:id (valid bodies only)', () => {
    it('replaces the settings, read back through GET', async () => {
      const p = await create();
      const settings = { ...SETTINGS, depth: 3, lookbackHours: 168 };
      const res = await patch(p.id, { settings });
      expect(res.statusCode).toBe(200);
      expect(res.json().project.settings).toEqual(settings);
      expect((await get(p.id)).json().project.settings).toEqual(settings);
    });

    it('replaces the name, read back through GET', async () => {
      const p = await create();
      const res = await patch(p.id, { name: 'Renamed' });
      expect(res.statusCode).toBe(200);
      expect(res.json().project.name).toBe('Renamed');
      expect((await get(p.id)).json().project.name).toBe('Renamed');
    });

    it('stores a whole new-shape brief and reloads it equal to what was saved', async () => {
      const p = await create();
      const brief = {
        description: 'Central banks',
        answers: [{ questionId: 'q1', question: 'Which?', answer: 'ECB', round: 1, how: 'own', target: 'brief.coverage' }],
        keywords: ['rates'],
        topicStatement: 'Monetary policy news.',
        coverage: ['Rate decisions', 'Inflation', 'Bond markets', 'Currencies', 'Banking rules', 'Crypto'],
        sections: ['Decisions', 'Markets', 'Outlook'],
        filterRules: ['Drop posts that sell courses'],
        sourceNote: 'Mostly official bank channels.',
        roundNotes: ['note'],
      };
      const res = await patch(p.id, { brief });
      expect(res.statusCode).toBe(200);
      expect(res.json().project.brief).toEqual(brief);
      expect((await get(p.id)).json().project.brief).toEqual(brief);
    });

    it('drops blank list items on save: coverage, sections, filter rules and keywords', async () => {
      const p = await create();
      const edited = {
        ...BRIEF,
        coverage: ['Rates', '', '  '],
        sections: ['', 'Decisions'],
        filterRules: ['  Drop posts that sell courses  ', ''],
        keywords: ['rates', ' '],
      };
      const res = await patch(p.id, { brief: briefToSave(edited) });
      expect(res.statusCode).toBe(200);
      const stored = (await get(p.id)).json().project.brief;
      expect(stored.coverage).toEqual(['Rates']);
      expect(stored.sections).toEqual(['Decisions']);
      expect(stored.filterRules).toEqual(['Drop posts that sell courses']);
      expect(stored.keywords).toEqual(['rates']);
    });

    it('saves a legacy brief in the new shape: exclusions become filter rules, no legacy key written', async () => {
      const p = await create();
      const saved = briefInNewShape(BRIEF);
      const res = await patch(p.id, { brief: saved });
      expect(res.statusCode).toBe(200);
      const stored = (db.getDb().prepare('SELECT brief_json FROM projects WHERE id = ?').get(p.id) as { brief_json: string }).brief_json;
      expect(JSON.parse(stored)).toEqual({ ...BRIEF, exclusions: undefined, filterRules: ['crypto'] });
      expect(stored).not.toContain('exclusions');
      expect((await get(p.id)).json().project.brief).toEqual(saved);
    });

    it('replaces the brief, read back through GET', async () => {
      const p = await create();
      const brief = { description: 'New', answers: [], keywords: ['a', 'b'], topicStatement: 'Fresh topic', exclusions: [] };
      const res = await patch(p.id, { brief });
      expect(res.statusCode).toBe(200);
      expect(res.json().project.brief).toEqual(brief);
      expect((await get(p.id)).json().project.brief).toEqual(brief);
    });

    it('replaces the seeds, read back through GET', async () => {
      const p = await create();
      const seeds = [
        { tgId: '5', username: 'five', title: 'Five', participants: 5 },
        { tgId: '6', username: null, title: 'Six', participants: null },
      ];
      const res = await patch(p.id, { seeds });
      expect(res.statusCode).toBe(200);
      expect(res.json().project.seeds).toEqual(seeds);
      expect((await get(p.id)).json().project.seeds).toEqual(seeds);
    });

    it('leaves the fields it was not sent as they were, and keeps id and createdAt', async () => {
      const p = await create();
      const res = await patch(p.id, { name: 'Only the name' });
      const after = res.json().project;
      expect(after).toEqual({ ...p, name: 'Only the name', updatedAt: after.updatedAt });
      expect(after.updatedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    });

    it('answers 404 for an unknown id with a valid body', async () => {
      const res = await patch('prj_missing', { name: 'Anything' });
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: 'Project not found.' });
    });

    it('settings PATCH from the Project page is byte-identical on a wizard-made project', async () => {
      // What NewProject.tsx posts: settings in the wizard's key order, reasoningEffort last.
      const wizardSettings = {
        depth: 1,
        lookbackHours: 72,
        postsPerChannel: 100,
        maxChannelsTotal: 60,
        maxSimilarPerChannel: 12,
        language: 'auto',
        reasoningEffort: 'low',
      };
      const created = await create({ name: 'Wizard project', brief: BRIEF, seeds: [SEED], settings: wizardSettings });
      const wizardJson = '{"depth":1,"lookbackHours":72,"postsPerChannel":100,"maxChannelsTotal":60,"maxSimilarPerChannel":12,"language":"auto","reasoningEffort":"low"}';
      expect(storedSettingsJson(created.id)).toBe(wizardJson);

      // What Project.tsx patchSettings sends: { settings: { ...project.settings, ...patch } },
      // here with depth changed to 2.
      const res = await patch(created.id, { settings: { ...(created.settings as object), depth: 2 } });
      expect(res.statusCode).toBe(200);
      const expectedSettings = { ...wizardSettings, depth: 2 };
      expect(res.payload).toBe(
        JSON.stringify({
          project: {
            id: created.id,
            name: 'Wizard project',
            brief: BRIEF,
            seeds: [SEED],
            settings: expectedSettings,
            createdAt: created.createdAt,
            updatedAt: res.json().project.updatedAt,
          },
        }),
      );
      expect(normalise(res.json())).toEqual({
        project: { id: '<id>', name: 'Wizard project', brief: BRIEF, seeds: [SEED], settings: expectedSettings, createdAt: '<ts>', updatedAt: '<ts>' },
      });
      expect(res.json().project.createdAt).toBe(created.createdAt);
      expect(storedSettingsJson(created.id)).toBe(
        '{"depth":2,"lookbackHours":72,"postsPerChannel":100,"maxChannelsTotal":60,"maxSimilarPerChannel":12,"language":"auto","reasoningEffort":"low"}',
      );
    });
  });
});
