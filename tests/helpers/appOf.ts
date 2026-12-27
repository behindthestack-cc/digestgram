/**
 * The app of a test: only the routes it names, with what every answer needs.
 *
 * A test that sets its configuration first imports the routes after that, not at the top of the file,
 * and writes each path out, so that tools can follow it:
 *
 *   process.env.CONFIG_PATH = …;
 *   const { registerRuns } = await import('../src/server/api/runs.js');
 *   const app = appOf(registerRuns);
 *
 * A test of a rule about every route takes wholeApp.ts instead.
 */
import type { FastifyInstance } from 'fastify';
import { appWith, type Routes } from '../../src/server/http/app.js';

export function appOf(...routes: Routes[]): FastifyInstance {
  const app = appWith(...routes);
  // An address the app lacks is not a 404 here: a test that expects one would pass without its route.
  app.addHook('onRequest', async (req, reply) => {
    if (req.is404 && req.url.startsWith('/api/')) return reply.code(501).send({ error: `This app has no such route: ${req.method} ${req.url}` });
  });
  return app;
}

/**
 * For the start of a scope check, where a test asks a question and none of its rules is about the check
 * beside it. With it no check is made and none is noted on the run, so a test that reads a run's check,
 * or what a check changes such as the cost or a selection in use, takes the real one.
 */
export const noCheck = (): void => {};
