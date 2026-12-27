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
 * Handed in where the start of a question's scope check is asked for: no check starts, and the run has none.
 * For a test that asks a question and has no rule about the check beside it. A test that reads the check,
 * or what a check changes, such as the cost of a run or whether a selection is in use, hands in the real one.
 */
export const noCheck = (): void => {};
