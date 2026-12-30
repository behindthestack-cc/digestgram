import { beforeAll, describe, expect, it } from 'vitest';
import { asks, call, walked } from './helpers/refreshApp.js';
import { appOf, noCheck } from './helpers/appOf.js';
import { CLAUDE_MODELS } from '../src/shared/subscription.js';

/** A user never types a model of the Claude subscription (#176, ADR 0013): only the switch chooses it. */

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerRuns } = await import('../src/server/api/runs.js');
  const { registerPrompts } = await import('../src/server/api/prompts.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  return appOf(registerProjects, registerStartRun, registerRuns, registerPrompts, registerQuestions(noCheck), registerNewSelection);
});

let selectionId = '';
beforeAll(async () => {
  ({ selectionId } = await walked());
});

const MODEL = CLAUDE_MODELS.reader;
const question = { question: 'What is said?', columns: [] };
const project = (scopeCheck: object) => ({
  name: 'Harbour',
  brief: { description: 'd', answers: [], keywords: [], topicStatement: 't', coverage: [], sections: ['A'], sourceNote: '', filterRules: [] },
  seeds: [{ tgId: '1', username: 'alpha', title: 'Alpha', participants: 1000 }],
  settings: { depth: 1, lookbackHours: 24, postsPerChannel: 10, maxChannelsTotal: 5, maxSimilarPerChannel: 5, language: 'en', scopeCheck },
});

describe('a model of the Claude subscription that a user names', () => {
  it.each<[string, string, object]>([
    ['the model of a prompt', '/api/prompts', { name: 'p', values: { ...question, models: { reader: MODEL } } }],
    ['the reconciler’s model of a question', '/api/selections/SEL/analyses', { ...question, models: { reconciler: MODEL } }],
    ['the second model of a project', '/api/projects', project({ readerModel: MODEL })],
    ['the model of a selection’s settings', '/api/selections/SEL/selections', { model: MODEL }],
    ['the model a selection was made for', '/api/selections/SEL/selections', { madeFor: { checkId: 'c', models: { reader: MODEL } } }],
  ])('is refused with the reason: %s', async (_name, url, payload) => {
    const res = await call('POST', url.replace('SEL', selectionId), payload);
    expect(res.status, JSON.stringify(res.body)).toBe(400);
    expect(res.body.error).toContain('switch in Settings');
    expect(res.body.error).not.toContain('claude-subscription');
  });
});
