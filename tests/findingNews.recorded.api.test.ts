import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { asks, madeOf, refresh } from './helpers/refreshApp.js';
import { ask, rows, walk } from './helpers/refreshWorld.js';
import { parseQuestionSnapshot } from '../src/server/snapshot.js';
import { appOf, noCheck } from './helpers/appOf.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerQuestions(noCheck), registerRefresh);
});

/**
 * Two analyses are said not to have asked the same (#164). Nobody could say so of something that isn't
 * recorded, but a question's snapshot always has everything: questions came with release 0.6.0, which
 * wrote every field as recorded, as every version since; a refresh copies them. The conversions up to
 * 0.5.0 made only analyses of digests, and those are in no line of a question.
 */

type Known = { origin?: string };
function origins(of: unknown): string[] {
  if (typeof of !== 'object' || of === null) return [];
  const { origin } = of as Known;
  return typeof origin === 'string' ? [origin] : Object.values(of).flatMap(origins);
}

function allRecorded(snapshots: string[]) {
  for (const json of snapshots) {
    const snapshot = parseQuestionSnapshot(json);
    const known = origins([snapshot.question, snapshot.columns, snapshot.language, snapshot.instructions, snapshot.models, snapshot.temperature, snapshot.reasoningEffort, snapshot.wording]);
    expect(known).toEqual(Array(9).fill('recorded'));
    // One that lacked a field couldn't be read at all.
    const { language: _, ...without } = JSON.parse(json) as Record<string, unknown>;
    expect(() => parseQuestionSnapshot(JSON.stringify(without))).toThrow();
  }
}

describe('what a question’s snapshot has recorded', () => {
  it('is everything that is compared, in the questions that 0.6.0 to 0.8.0 stored', () => {
    const { analyses } = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'tests', 'fixtures', 'stored-snapshots.json'), 'utf8')) as { analyses: { kind: string }[] };
    const questions = analyses.filter((a) => a.kind === 'question');
    expect(questions).toHaveLength(4);
    allRecorded(questions.map((q) => JSON.stringify(q)));
  });

  it('is everything also in a new question and its refresh', async () => {
    const first = await walk();
    const ids = [await ask(first.selectionId), madeOf(await refresh(first.collectionId), 'analysis')];
    allRecorded(ids.map((id) => rows<{ snapshot: string }>('SELECT snapshot FROM analyses WHERE id = ?', id)[0]!.snapshot));
  });
});
