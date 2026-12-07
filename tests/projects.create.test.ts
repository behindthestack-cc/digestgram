import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/server/api.js';

// The wizard's create: a project is created with the brief in the new shape (answers with round,
// how and target, and the round notes). buildApp() and app.inject on a throwaway database and config.

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-projects-create-'));
const real = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  real
    .replace('./data/digestgram.sqlite', path.join(tmp, 'test.sqlite'))
    .replace('./data/telegram.session', path.join(tmp, 'telegram.session')),
);

const BRIEF = {
  description: 'Deutsche Kanäle über Zahlungen und Fintech.',
  answers: [
    { questionId: 'language', question: 'Which language?', answer: 'de', round: 1, how: 'recommended', target: 'settings.language' },
    { questionId: 'topics', question: 'Which topics?', answer: 'Zahlungen\nRegulierung', round: 1, how: 'own', target: 'brief.coverage' },
    { questionId: 'rules', question: 'What to drop?', answer: 'ads', round: 2, how: 'doesnt_matter', target: 'brief.filterRules' },
  ],
  keywords: ['fintech', 'zahlungen'],
  topicStatement: 'Fintech-Nachrichten aus dem DACH-Raum.',
  coverage: ['Zahlungen', 'Regulierung'],
  sections: ['Zahlungen', 'Regulierung', 'Finanzierung'],
  filterRules: ['Beiträge verwerfen, die Kurse bewerben'],
  sourceNote: 'Meist Branchenkanäle.',
  roundNotes: ['Fokus auf die Schweiz'],
};
const SETTINGS = {
  depth: 1,
  lookbackHours: 168,
  postsPerChannel: 50,
  maxChannelsTotal: 20,
  maxSimilarPerChannel: 5,
  language: 'de',
  reasoningEffort: 'low',
};

describe('POST /api/projects from the wizard', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = buildApp();
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
  });

  it('stores the brief in the new shape and reads it back through GET', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: { name: 'Fintech DACH', brief: BRIEF, seeds: [{ tgId: '1', username: 'a', title: 'A', participants: 10 }], settings: SETTINGS },
    });
    expect(res.statusCode).toBe(201);
    const got = await app.inject({ method: 'GET', url: `/api/projects/${res.json().project.id}` });
    const { brief, settings } = got.json().project;
    expect(brief).toEqual(BRIEF);
    expect(brief).not.toHaveProperty('exclusions');
    expect(settings.language).toBe('de');
    expect(settings.lookbackHours).toBe(168);
  });
});
