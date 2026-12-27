import { beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { loadPipeline, type Pipeline } from './fixtures/bubble.js';
import type { Project } from '../src/shared/types.js';
import { appOf } from './helpers/appOf.js';

/** A project's walk topic: a field of its own, apart from the brief (#92). */

let db: Pipeline['db'];
let app: FastifyInstance;

beforeAll(async () => {
  ({ db } = await loadPipeline());
  const { registerProjects } = await import('../src/server/api/projects.js');
  app = appOf(registerProjects);
});

const brief = { description: 'd', answers: [], keywords: [], topicStatement: 'Harbour tariffs', coverage: ['fees'], filterRules: ['Drop posts that are jokes'] };
const settings = { depth: 0, lookbackHours: 72, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' };
const seeds = [{ tgId: '1', username: 'alpha', title: 'Alpha', participants: 1 }];
const body = { name: 'Harbours', brief, seeds, settings };

const send = async (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as { project: Project; error?: string } };
};
const create = async (extra: object = {}) => (await send('POST', '/api/projects', { ...body, ...extra })).body.project;
const read = async (id: string) => (await send('GET', `/api/projects/${id}`)).body.project;

describe('the walk topic of a project', () => {
  it('is empty unless given, so that a project without one is answered as before', async () => {
    const project = await create();
    expect(await read(project.id)).not.toHaveProperty('walkTopic');
    expect(await read((await create({ walkTopic: { topicStatement: '  ', coverage: ['  '] } })).id)).not.toHaveProperty('walkTopic');
  });

  it('is stored with its blanks trimmed, and a change replaces it whole', async () => {
    const project = await create({ walkTopic: { topicStatement: ' Harbours ', coverage: ['ports', ' '] } });
    expect((await read(project.id)).walkTopic).toEqual({ topicStatement: 'Harbours', coverage: ['ports'] });
    await send('PATCH', `/api/projects/${project.id}`, { walkTopic: { topicStatement: 'Shipping' } });
    expect((await read(project.id)).walkTopic).toEqual({ topicStatement: 'Shipping', coverage: [] });
  });

  it('is not cleared by a client that doesn’t send it, and is by null or an empty one', async () => {
    const walkTopic = { topicStatement: 'Harbours', coverage: [] };
    const project = await create({ walkTopic });
    const patched = await send('PATCH', `/api/projects/${project.id}`, { name: 'Ports', brief, seeds, settings });
    expect(patched.body.project.walkTopic).toEqual(walkTopic);
    await send('PATCH', `/api/projects/${project.id}`, { walkTopic: null });
    expect(await read(project.id)).not.toHaveProperty('walkTopic');
    await send('PATCH', `/api/projects/${project.id}`, { walkTopic });
    await send('PATCH', `/api/projects/${project.id}`, { walkTopic: { topicStatement: '', coverage: [] } });
    expect(await read(project.id)).not.toHaveProperty('walkTopic');
  });

  it('needs a topic statement when it has coverage', async () => {
    const res = await send('POST', '/api/projects', { ...body, walkTopic: { topicStatement: '', coverage: ['ports'] } });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/walk topic/i);
  });

  it('leaves the brief as it was', async () => {
    const project = await create({ walkTopic: { topicStatement: 'Harbours', coverage: [] } });
    expect((await read(project.id)).brief).toEqual((await create()).brief);
    expect(db.getProject(project.id)!.brief).toEqual(project.brief);
  });
});
