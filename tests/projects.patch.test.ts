import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { registerProjects } from '../src/server/api/projects.js';
import { appOf } from './helpers/appOf.js';
import * as db from '../src/server/db.js';
import { briefInNewShape, briefToSave } from '../src/shared/brief.js';

// PATCH /api/projects/:id (spec #25, ticket 4; ADR 0001): validated as on create, each field
// present replaces the stored value whole. Route seam: appOf(registerProjects) and app.inject on a throwaway
// database and config, set up as tests/projects.routes.test.ts does. Stored rows are read
// through the database facade. zod is v4, so the messages use its wording.

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-projects-patch-'));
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

type Row = { name: string; brief_json: string; seeds_json: string; settings_json: string; updated_at: string };

describe('PATCH /api/projects/:id', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = appOf(registerProjects);
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  const patch = (id: string, payload: unknown) =>
    app.inject({ method: 'PATCH', url: `/api/projects/${id}`, payload: payload as object });
  // A JSON null body cannot go through `payload` (light-my-request treats null as "no body"),
  // so a raw string with an explicit content type is sent.
  const patchRaw = (id: string, payload: string) =>
    app.inject({ method: 'PATCH', url: `/api/projects/${id}`, headers: { 'content-type': 'application/json' }, payload });
  // No payload and no content type: the body reaches the handler as undefined.
  const patchMissing = (id: string) => app.inject({ method: 'PATCH', url: `/api/projects/${id}` });
  const create = async () => {
    const res = await app.inject({ method: 'POST', url: '/api/projects', payload: valid() });
    expect(res.statusCode).toBe(201);
    return res.json().project as { id: string };
  };
  const row = (id: string) => db.getDb().prepare('SELECT * FROM projects WHERE id = ?').get(id) as Row;

  /** Send a refused body and check the exact 400 and that the stored row did not change. */
  async function expectRefused(send: (id: string) => ReturnType<typeof patch>, error: string) {
    const { id } = await create();
    const before = row(id);
    const res = await send(id);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error });
    expect(row(id)).toEqual(before);
  }

  const settingsWith = (over: Record<string, unknown>) => ({ ...SETTINGS, ...over });

  describe('refusals', () => {
    it('refuses partial settings', () =>
      expectRefused((id) => patch(id, { settings: { depth: 2 } }), 'Invalid input: expected number, received undefined'));

    it.each([
      ['depth above 4', { depth: 5 }, 'Too big: expected number to be <=4'],
      ['depth below 0', { depth: -1 }, 'Too small: expected number to be >=0'],
      ['depth not an integer', { depth: 1.5 }, 'Invalid input: expected int, received number'],
      ['lookbackHours below 1', { lookbackHours: 0 }, 'Too small: expected number to be >=1'],
      ['lookbackHours above 2160', { lookbackHours: 2161 }, 'Too big: expected number to be <=2160'],
      ['postsPerChannel below 10', { postsPerChannel: 9 }, 'Posts per channel: from 10 to 400.'],
      ['postsPerChannel above 400', { postsPerChannel: 401 }, 'Posts per channel: from 10 to 400.'],
      ['postsPerChannel not an integer', { postsPerChannel: 10.5 }, 'Posts per channel: a whole number from 10 to 400.'],
      ['maxChannelsTotal below 1', { maxChannelsTotal: 0 }, 'Max channels: from 1 to 300.'],
      ['maxChannelsTotal above 300', { maxChannelsTotal: 301 }, 'Max channels: from 1 to 300.'],
      ['maxChannelsTotal not an integer', { maxChannelsTotal: 10.5 }, 'Max channels: a whole number from 1 to 300.'],
      ['maxSimilarPerChannel below 1', { maxSimilarPerChannel: 0 }, 'Similar per channel: from 1 to 50.'],
      ['maxSimilarPerChannel above 50', { maxSimilarPerChannel: 51 }, 'Similar per channel: from 1 to 50.'],
      ['maxSimilarPerChannel not an integer', { maxSimilarPerChannel: 10.5 }, 'Similar per channel: a whole number from 1 to 50.'],
    ])('refuses settings with %s', (_label, over, error) =>
      expectRefused((id) => patch(id, { settings: settingsWith(over) }), error));

    it('refuses empty seeds', () => expectRefused((id) => patch(id, { seeds: [] }), 'Pick at least one seed channel.'));

    it('refuses an empty name', () =>
      expectRefused((id) => patch(id, { name: '' }), 'Too small: expected string to have >=2 characters'));
    it('refuses a name too short after trimming', () =>
      expectRefused((id) => patch(id, { name: ' a ' }), 'Too small: expected string to have >=2 characters'));
    it('refuses a name over 120 characters', () =>
      expectRefused((id) => patch(id, { name: 'x'.repeat(121) }), 'Too big: expected string to have <=120 characters'));
    it('refuses a non-string name', () =>
      expectRefused((id) => patch(id, { name: 5 }), 'Invalid input: expected string, received number'));

    it('refuses null for name', () =>
      expectRefused((id) => patch(id, { name: null }), 'Invalid input: expected string, received null'));
    it('refuses null for brief', () =>
      expectRefused((id) => patch(id, { brief: null }), 'Invalid input: expected object, received null'));
    it('refuses null for seeds', () =>
      expectRefused((id) => patch(id, { seeds: null }), 'Invalid input: expected array, received null'));
    it('refuses null for settings', () =>
      expectRefused((id) => patch(id, { settings: null }), 'Invalid input: expected object, received null'));

    it('refuses a JSON null body', () =>
      expectRefused((id) => patchRaw(id, 'null'), 'Invalid input: expected object, received null'));
    it('refuses a string body', () =>
      expectRefused((id) => patchRaw(id, '"hello"'), 'Invalid input: expected object, received string'));
    it('refuses an array body', () =>
      expectRefused((id) => patchRaw(id, '[]'), 'Invalid input: expected object, received array'));
    it('refuses a missing body', () =>
      expectRefused((id) => patchMissing(id), 'Invalid input: expected object, received undefined'));
  });

  describe('unknown id', () => {
    const notFound = { error: 'Project not found.' };

    it('is 404 with an invalid body', async () => {
      const res = await patch('prj_missing', { settings: { depth: 2 } });
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual(notFound);
    });
    it('is 404 with a null body', async () => {
      const res = await patchRaw('prj_missing', 'null');
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual(notFound);
    });
    it('is 404 with a missing body', async () => {
      const res = await patchMissing('prj_missing');
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual(notFound);
    });
  });

  describe('accepted bodies', () => {
    it('{} returns 200 and changes only updatedAt, the JSON columns byte-identical', async () => {
      const { id } = await create();
      const before = row(id);
      const beforeProject = (await app.inject({ method: 'GET', url: `/api/projects/${id}` })).json().project;
      await new Promise((r) => setTimeout(r, 5));
      const res = await patch(id, {});
      expect(res.statusCode).toBe(200);
      const after = res.json().project;
      expect(after.updatedAt).not.toBe(beforeProject.updatedAt);
      expect({ ...after, updatedAt: '' }).toEqual({ ...beforeProject, updatedAt: '' });
      const rowAfter = row(id);
      expect(rowAfter.name).toBe(before.name);
      expect(rowAfter.brief_json).toBe(before.brief_json);
      expect(rowAfter.seeds_json).toBe(before.seeds_json);
      expect(rowAfter.settings_json).toBe(before.settings_json);
      expect(rowAfter.updated_at).not.toBe(before.updated_at);
    });

    it('1. trims a name', async () => {
      const { id } = await create();
      const res = await patch(id, { name: '  Spaced out  ' });
      expect(res.statusCode).toBe(200);
      expect(res.json().project.name).toBe('Spaced out');
      expect(row(id).name).toBe('Spaced out');
    });

    it('2. defaults the missing fields of a partial brief', async () => {
      const { id } = await create();
      const res = await patch(id, { brief: { description: 'Only this' } });
      expect(res.statusCode).toBe(200);
      const expected = { description: 'Only this', answers: [], keywords: [], topicStatement: '', exclusions: [] };
      expect(res.json().project.brief).toEqual(expected);
      expect(row(id).brief_json).toBe(JSON.stringify(expected));
    });

    it('3. strips unknown keys in brief, settings and a seed, and ignores unknown top-level keys', async () => {
      const { id } = await create();
      const res = await patch(id, {
        bogus: 1,
        brief: { ...BRIEF, extra: 'x' },
        seeds: [{ ...SEED, extra: 'x' }],
        settings: { ...SETTINGS, extra: 'x' },
      });
      expect(res.statusCode).toBe(200);
      const r = row(id);
      expect(r.brief_json).toBe(JSON.stringify(BRIEF));
      expect(r.seeds_json).toBe(JSON.stringify([SEED]));
      expect(r.settings_json).toBe(JSON.stringify(SETTINGS));
      expect(res.json().project).not.toHaveProperty('bogus');
    });

    it('4. stores a seed without participants with null', async () => {
      const { id } = await create();
      const res = await patch(id, { seeds: [{ tgId: '2', username: null, title: 'Beta' }] });
      expect(res.statusCode).toBe(200);
      const expected = [{ tgId: '2', username: null, title: 'Beta', participants: null }];
      expect(res.json().project.seeds).toEqual(expected);
      expect(row(id).seeds_json).toBe(JSON.stringify(expected));
    });

    it('5. stores settings without language with auto', async () => {
      const { id } = await create();
      const { language: _l, reasoningEffort: _r, ...noLanguage } = SETTINGS;
      const res = await patch(id, { settings: noLanguage });
      expect(res.statusCode).toBe(200);
      expect(res.json().project.settings).toEqual({ ...noLanguage, language: 'auto' });
      expect(row(id).settings_json).toBe(JSON.stringify({ ...noLanguage, language: 'auto' }));
    });

    it("6. stores JSON in the schema's key order, not the input's", async () => {
      const { id } = await create();
      const reversed = {
        language: 'de',
        maxSimilarPerChannel: 7,
        maxChannelsTotal: 30,
        postsPerChannel: 60,
        lookbackHours: 24,
        depth: 3,
      };
      const res = await patch(id, { settings: reversed });
      expect(res.statusCode).toBe(200);
      expect(row(id).settings_json).toBe(
        '{"depth":3,"lookbackHours":24,"postsPerChannel":60,"maxChannelsTotal":30,"maxSimilarPerChannel":7,"language":"de"}',
      );
    });

    it('replaces a present field whole and leaves the others', async () => {
      const { id } = await create();
      const before = row(id);
      const res = await patch(id, { name: 'Renamed' });
      expect(res.statusCode).toBe(200);
      const after = row(id);
      expect(after.name).toBe('Renamed');
      expect(after.brief_json).toBe(before.brief_json);
      expect(after.seeds_json).toBe(before.seeds_json);
      expect(after.settings_json).toBe(before.settings_json);
    });
  });

  describe('brief saves from the Project page', () => {
    const storedBrief = (id: string) => JSON.parse(row(id).brief_json);

    it('stores a whole new-shape brief and reloads it equal to what was saved', async () => {
      const { id } = await create();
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
      const res = await patch(id, { brief });
      expect(res.statusCode).toBe(200);
      expect(res.json().project.brief).toEqual(brief);
      expect(storedBrief(id)).toEqual(brief);
    });

    it('saves a legacy brief in the new shape: exclusions become filter rules, no legacy key written', async () => {
      const { id } = await create();
      const saved = briefInNewShape(BRIEF);
      const res = await patch(id, { brief: saved });
      expect(res.statusCode).toBe(200);
      expect(storedBrief(id)).toEqual({ ...BRIEF, exclusions: undefined, filterRules: ['crypto'] });
      expect(row(id).brief_json).not.toContain('exclusions');
      expect(res.json().project.brief).toEqual(saved);
    });

    it('drops blank list items on save: coverage, sections, filter rules and keywords', async () => {
      const { id } = await create();
      const edited = {
        ...BRIEF,
        coverage: ['Rates', '', '  '],
        sections: ['', 'Decisions'],
        filterRules: ['  Drop posts that sell courses  ', ''],
        keywords: ['rates', ' '],
      };
      const res = await patch(id, { brief: briefToSave(edited) });
      expect(res.statusCode).toBe(200);
      const stored = storedBrief(id);
      expect(stored.coverage).toEqual(['Rates']);
      expect(stored.sections).toEqual(['Decisions']);
      expect(stored.filterRules).toEqual(['Drop posts that sell courses']);
      expect(stored.keywords).toEqual(['rates']);
    });
  });
});
