/**
 * The app with all routes. Only for tests of a rule about every route, such as the privacy of comments,
 * the recorded answers, the deletion of everything and the list of routes. Every other test names the
 * routes it asks (appOf.ts).
 */
import type { FastifyInstance } from 'fastify';

/** Loads the server only when called, after the test has set its configuration. */
export async function wholeApp(): Promise<FastifyInstance> {
  const { buildApp } = await import('../../src/server/api.js');
  return buildApp();
}
