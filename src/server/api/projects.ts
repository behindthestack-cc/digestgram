// The project routes.

import type { FastifyInstance } from 'fastify';
import * as db from '../db.js';
import { deletePart, deletionOf } from '../db/deletion.js';
import { jobGoingIn } from '../pipeline/runLedger.js';
import { createProjectFrom, patchProject } from '../projects.js';
import { inUseWords } from '../../shared/deletion.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

export function registerProjects(app: FastifyInstance): void {
  // ---------------------------------------------------------------- projects
  app.get('/api/projects', async (_req, reply) => reply.send({ projects: db.listProjects() }));

  app.post('/api/projects', async (req, reply) => {
    const result = createProjectFrom(req.body);
    if (!result.ok) return fail(reply, result.error);
    return reply.code(201).send({ project: result.project });
  });

  app.get('/api/projects/:id', async (req, reply) => {
    const project = db.getProject((req.params as { id: Id }).id);
    if (!project) return fail(reply, 'Project not found.', 404);
    return reply.send({
      project,
      runs: db.listRuns(project.id),
      digests: db.listDigests(project.id),
    });
  });

  app.patch('/api/projects/:id', async (req, reply) => {
    const result = patchProject((req.params as { id: Id }).id, req.body);
    if (result.ok) return reply.send({ project: result.project });
    if ('notFound' in result) return fail(reply, 'Project not found.', 404);
    return fail(reply, result.error);
  });

  app.get('/api/projects/:id/deletion', async (req, reply) => {
    const { id } = req.params as { id: Id };
    const deletion = deletionOf('project', id);
    if (!deletion) return fail(reply, 'Project not found.', 404);
    return reply.send({ ...deletion, inUse: jobGoingIn(id) });
  });

  // With a token, only what its list named is deleted; without one, whatever is there.
  app.delete('/api/projects/:id', async (req, reply) => {
    const { id } = req.params as { id: Id };
    const inUse = jobGoingIn(id);
    if (inUse) return reply.code(409).send({ error: inUseWords(inUse), inUse });
    const token = (req.body as { token?: unknown } | undefined)?.token;
    if (typeof token !== 'string') {
      db.deleteProject(id);
      return reply.send({ ok: true });
    }
    const result = deletePart('project', id, token);
    if (result.ok) return reply.send({ ok: true });
    if (result.reason === 'gone') return fail(reply, 'Project not found.', 404);
    const error =
      result.reason === 'in_use'
        ? inUseWords(result.inUse!)
        : 'What goes with it has changed since you opened this. Nothing was deleted; look at the list again.';
    return reply.code(409).send({ error, list: result.list, token: result.token, inUse: result.inUse });
  });
}
