// An app with what every answer needs: no copy on the browser's disk, a body that may be empty, and errors as JSON.

import Fastify, { type FastifyInstance } from 'fastify';
import { holdingSource } from '../models/roles.js';
import { errorMessage } from '../util.js';

/** Some routes of the server: a function that gives them to an app. */
export type Routes = (app: FastifyInstance) => void;

/** The routes of each app that was built, for what has to know all of them, such as a test that looks into every answer. */
export const routesOf = new WeakMap<FastifyInstance, { method: string; url: string }[]>();

/** An app that answers these routes. The server's has all of them (api.ts); a test names those it asks. */
export function appWith(...parts: Routes[]): FastifyInstance {
  const app = Fastify({ logger: false, bodyLimit: 2 * 1024 * 1024 });
  const routes: { method: string; url: string }[] = [];
  routesOf.set(app, routes);
  app.addHook('onRoute', (route) => {
    for (const method of [route.method].flat()) routes.push({ method, url: route.url });
  });

  // Answers hold people's comments, and a copy on the browser's disk would outlast their deletion.
  app.addHook('onRequest', async (req, reply) => {
    if (req.url.startsWith('/api/')) reply.header('cache-control', 'no-store');
  });

  // A request asks by the switch as it found it, however long it takes to work out what it starts. After the
  // body is read: what is stored before that isn't carried over to it.
  app.addHook('preHandler', (_req, _reply, done) => holdingSource(done));

  // A bodyless POST is legitimate here ("start run", "cancel", "verify", "logout"). Fastify's
  // default JSON parser rejects an empty body with a 400, so treat it as an empty object.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    const text = (body as string).trim();
    if (text === '') return done(null, {});
    try {
      done(null, JSON.parse(text));
    } catch {
      const err = new Error('Body is not valid JSON.') as Error & { statusCode?: number };
      err.statusCode = 400;
      done(err, undefined);
    }
  });

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    // Respect the status the error carries (400 for a bad body, 413 for too large, …) and
    // only treat genuinely unexpected failures as 500s.
    const status = typeof err.statusCode === 'number' && err.statusCode >= 400 ? err.statusCode : 500;
    if (status >= 500) console.error('[api]', err);
    reply.code(status).send({ error: errorMessage(err) });
  });

  for (const register of parts) register(app);

  return app;
}
