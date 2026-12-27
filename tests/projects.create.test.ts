import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { registerProjects } from '../src/server/api/projects.js';
import { appOf } from './helpers/appOf.js';
import { initialDraft, recordRound, setOwnAnswer, wizardBrief } from '../src/shared/interviewAnswers.js';
import type { InterviewSummary, RoundQuestion } from '../src/shared/planner.js';

// The wizard's create: a project is created with the brief in the new shape (answers with round,
// how and target, and the round notes). appOf(registerProjects) and app.inject on a throwaway database and config.

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-projects-create-'));
const real = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  real
    .replace('./data/digestgram.sqlite', path.join(tmp, 'test.sqlite'))
    .replace('./data/telegram.session', path.join(tmp, 'telegram.session')),
);

// The brief the wizard builds from an edited summary, the answers of two rounds and their notes.
const QUESTIONS: RoundQuestion[] = [
  { id: 'language', question: 'Which language?', kind: 'choice', options: ['de', 'en'], recommended: 'de', target: 'settings.language' },
  { id: 'topics', question: 'Which topics?', kind: 'text', recommended: 'Zahlungen', target: 'brief.coverage' },
];
const ROUNDS = [
  recordRound(QUESTIONS, { topics: setOwnAnswer(initialDraft(QUESTIONS[1]!), 'Zahlungen\nRegulierung') }, 'Fokus auf die Schweiz', 1),
  recordRound([QUESTIONS[0]!], {}, '', 2),
];
const SUMMARY: InterviewSummary = {
  language: 'de',
  topicStatement: 'Fintech-Nachrichten aus dem DACH-Raum.',
  coverage: ['Zahlungen', 'Regulierung', ''],
  sections: ['Zahlungen', 'Regulierung', 'Finanzierung'],
  filterRules: ['Beiträge verwerfen, die Kurse bewerben'],
  sourceNote: 'Meist Branchenkanäle.',
  keywords: ['fintech', 'zahlungen'],
};
const BRIEF = wizardBrief(SUMMARY, 'Deutsche Kanäle über Zahlungen und Fintech.', ROUNDS);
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
    app = appOf(registerProjects);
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
    expect(brief.coverage).toEqual(['Zahlungen', 'Regulierung']);
    expect(brief.roundNotes).toEqual(['Fokus auf die Schweiz']);
    expect(brief.answers.map((a: { round: number; how: string; target: string }) => [a.round, a.how, a.target])).toEqual([
      [1, 'recommended', 'settings.language'],
      [1, 'own', 'brief.coverage'],
      [2, 'recommended', 'settings.language'],
    ]);
    expect(brief).not.toHaveProperty('exclusions');
    expect(settings.language).toBe('de');
    expect(settings.lookbackHours).toBe(168);
  });
});
